using System.Collections.Concurrent;
using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using Isopoh.Cryptography.Argon2;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Npgsql;
using SahulatAI.Application.Features.Auth;
using SahulatAI.Infrastructure.Persistence;

namespace SahulatAI.UnitTests;

[Collection("Postgres integration")]
public sealed class PasswordRecoveryTests
{
    private static NpgsqlDataSource Restricted() => NpgsqlDataSource.Create(Environment.GetEnvironmentVariable("SAHULAT_PHASE1_TEST_CART_CONNECTION")!);
    private static NpgsqlDataSource Admin() => NpgsqlDataSource.Create(Environment.GetEnvironmentVariable("SAHULAT_PHASE1_TEST_ADMIN_CONNECTION")!);
    private static byte[] Hash(string token) => SHA256.HashData(Encoding.UTF8.GetBytes(token));
    private static string Password() => Guid.NewGuid().ToString("N");
    private static async Task SetPassword(NpgsqlDataSource db, Guid user, string password)
    {
        await using var command = db.CreateCommand("UPDATE iam.users SET password_hash=@hash,email_verified_at=now() WHERE id=@user");
        command.Parameters.AddWithValue("hash", Argon2.Hash(password));
        command.Parameters.AddWithValue("user", user);
        await command.ExecuteNonQueryAsync();
    }

    [PostgresIntegrationFact]
    public async Task ResetTokensAreHashedExpiringReplacedSingleUseAndDoNotGrantPasswordWrites()
    {
        await using var fixture = await PhaseOneCommerceRegressionTests.Fixture.CreateAsync();
        await using var db = Restricted(); await using var admin = Admin();
        var store = new PostgresPasswordRecoveryStore(new(db));
        var auth = new PostgresUserAuthenticator(new(db));
        var old = Password(); await SetPassword(admin, fixture.Buyer, old);
        var email = fixture.Buyer + "@phase1.invalid";
        var signedIn = (await auth.AuthenticateAsync(email, old, default))!;
        var first = Password(); var second = Password(); var nextPassword = Password();
        Assert.Null(await store.IssueAsync("absent@example.invalid", Hash(first), default));
        Assert.Equal(email, await store.IssueAsync(email, Hash(first), default));
        Assert.Null(await store.IssueAsync(email, Hash(second), default));
        await fixture.ExecuteAsync("UPDATE iam.password_resets SET requested_at=clock_timestamp()-interval '61 seconds' WHERE user_id=@buyer");
        Assert.Equal(email, await store.IssueAsync(email, Hash(second), default));
        Assert.False(await store.CompleteAsync(Hash(first), nextPassword, default));
        var results = await Task.WhenAll(store.CompleteAsync(Hash(second), nextPassword, default), store.CompleteAsync(Hash(second), nextPassword, default));
        Assert.Single(results, result => result);
        Assert.False(await auth.ValidateSessionAsync(fixture.Buyer, signedIn.CredentialStamp, default));
        Assert.Null(await auth.AuthenticateAsync(email, old, default));
        Assert.NotNull(await auth.AuthenticateAsync(email, nextPassword, default));
        Assert.Equal(email, await store.IssueAsync(email, Hash(first), default));
        await fixture.ExecuteAsync("UPDATE iam.password_resets SET requested_at=clock_timestamp()-interval '31 minutes',expires_at=clock_timestamp()-interval '1 minute' WHERE user_id=@buyer");
        Assert.False(await store.CompleteAsync(Hash(first), Password(), default));
        Assert.Equal(email, await store.IssueAsync(email, Hash(second), default));
        await SetPassword(admin, fixture.Buyer, Password());
        Assert.False(await store.CompleteAsync(Hash(second), Password(), default));
        await using var privileges = db.CreateCommand("SELECT NOT has_table_privilege(current_user,'iam.password_resets','SELECT') AND NOT has_column_privilege(current_user,'iam.users','password_hash','UPDATE') AND NOT EXISTS(SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) a WHERE p.oid='iam.complete_password_reset(bytea,text)'::regprocedure AND a.grantee=0 AND a.privilege_type='EXECUTE')");
        Assert.True(await privileges.ExecuteScalarAsync() is true);
    }

    [PostgresIntegrationFact]
    public async Task RealCookieRecoveryKeepsAccountsPrivateConsumesLinkAndRevokesOldSessions()
    {
        await using var fixture = await PhaseOneCommerceRegressionTests.Fixture.CreateAsync();
        await using var admin = Admin(); var old = Password(); var updated = Password();
        await SetPassword(admin, fixture.Buyer, old);
        var mail = new CaptureMail();
        using var baseFactory = new PostgresMarketplaceIntegrationTests.IntegrationFactory(Environment.GetEnvironmentVariable("SAHULAT_PHASE1_TEST_CART_CONNECTION")!, Path.GetTempPath());
        using var factory = baseFactory.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
        { services.RemoveAll<IRecoveryEmailSender>(); services.AddSingleton<IRecoveryEmailSender>(mail); }));
        using var session = factory.CreateClient(); using var anonymous = factory.CreateClient();
        foreach (var client in new[] { session, anonymous }) client.DefaultRequestHeaders.Add("Origin", "http://localhost:3000");
        var email = fixture.Buyer + "@phase1.invalid";
        Assert.Equal(HttpStatusCode.OK, (await session.PostAsJsonAsync("/api/v1/auth/login", new { email, password = old })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await anonymous.PostAsJsonAsync("/api/v1/auth/forgot-password", new { email = "invalid" })).StatusCode);
        var known = await anonymous.PostAsJsonAsync("/api/v1/auth/forgot-password", new { email });
        var unknown = await anonymous.PostAsJsonAsync("/api/v1/auth/forgot-password", new { email = "absent@example.invalid" });
        Assert.Equal(HttpStatusCode.Accepted, known.StatusCode); Assert.Equal(known.StatusCode, unknown.StatusCode);
        Assert.Equal(await known.Content.ReadAsStringAsync(), await unknown.Content.ReadAsStringAsync());
        Assert.Equal(HttpStatusCode.TooManyRequests, (await anonymous.PostAsJsonAsync("/api/v1/auth/forgot-password", new { email })).StatusCode);
        var sent = Assert.Single(mail.Messages); Assert.Equal(email, sent.Recipient);
        Assert.StartsWith("http://localhost:3000/reset-password#token=", sent.Url);
        var token = sent.Url.Split("#token=")[1]; Assert.Equal(43, token.Length);
        Assert.DoesNotContain(token, await known.Content.ReadAsStringAsync());
        Assert.Equal(HttpStatusCode.BadRequest, (await anonymous.PostAsJsonAsync("/api/v1/auth/reset-password", new { token, password = "short" })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await anonymous.PostAsJsonAsync("/api/v1/auth/reset-password", new { token, password = updated })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await anonymous.PostAsJsonAsync("/api/v1/auth/reset-password", new { token, password = updated })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await session.GetAsync("/api/v1/auth/me")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.PostAsJsonAsync("/api/v1/auth/login", new { email, password = old })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await anonymous.PostAsJsonAsync("/api/v1/auth/login", new { email, password = updated })).StatusCode);
    }

    [PostgresIntegrationFact]
    public async Task FailedDeliveryRevokesItsTokenWithoutRevealingAccountExistence()
    {
        await using var fixture = await PhaseOneCommerceRegressionTests.Fixture.CreateAsync();
        await using var admin = Admin(); await SetPassword(admin, fixture.Buyer, Password());
        using var baseFactory = new PostgresMarketplaceIntegrationTests.IntegrationFactory(Environment.GetEnvironmentVariable("SAHULAT_PHASE1_TEST_CART_CONNECTION")!, Path.GetTempPath());
        using var factory = baseFactory.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
        { services.RemoveAll<IRecoveryEmailSender>(); services.AddSingleton<IRecoveryEmailSender>(new CaptureMail { Fail = true }); }));
        using var client = factory.CreateClient(); client.DefaultRequestHeaders.Add("Origin", "http://localhost:3000");
        var known = await client.PostAsJsonAsync("/api/v1/auth/forgot-password", new { email = fixture.Buyer + "@phase1.invalid" });
        var unknown = await client.PostAsJsonAsync("/api/v1/auth/forgot-password", new { email = "absent@example.invalid" });
        Assert.Equal(HttpStatusCode.Accepted, known.StatusCode);
        Assert.Equal(await known.Content.ReadAsStringAsync(), await unknown.Content.ReadAsStringAsync());
        await using var count = admin.CreateCommand("SELECT count(*) FROM iam.password_resets WHERE user_id=@user");
        count.Parameters.AddWithValue("user", fixture.Buyer); Assert.Equal(0L, await count.ExecuteScalarAsync());
    }

    private sealed class CaptureMail : IRecoveryEmailSender
    {
        public bool Enabled => true;
        public bool Fail { get; init; }
        public ConcurrentBag<(string Recipient, string Url)> Messages { get; } = [];
        public Task SendAsync(string recipient, string resetUrl, CancellationToken token)
        {
            if (Fail) throw new System.Net.Mail.SmtpException("Labelled fixture delivery failure");
            Messages.Add((recipient, resetUrl)); return Task.CompletedTask;
        }
    }
}
