using Isopoh.Cryptography.Argon2;
using Npgsql;
using SahulatAI.Application.Features.Auth;

namespace SahulatAI.Infrastructure.Persistence;

public sealed class PostgresPasswordRecoveryStore(IdentityDataSource identity) : IPasswordRecoveryStore
{
    public async Task<string?> IssueAsync(string email, byte[] tokenHash, CancellationToken token)
    {
        await using var command = identity.DataSource.CreateCommand("SELECT iam.issue_password_reset(@email,@hash)");
        command.Parameters.AddWithValue("email", email.Trim().ToLowerInvariant());
        command.Parameters.AddWithValue("hash", tokenHash);
        return await command.ExecuteScalarAsync(token) as string;
    }

    public async Task<bool> CompleteAsync(byte[] tokenHash, string password, CancellationToken token)
    {
        var hash = Argon2.Hash(password);
        await using var command = identity.DataSource.CreateCommand("SELECT iam.complete_password_reset(@token,@password)");
        command.Parameters.AddWithValue("token", tokenHash);
        command.Parameters.AddWithValue("password", hash);
        return await command.ExecuteScalarAsync(token) is true;
    }

    public async Task RevokeAsync(byte[] tokenHash, CancellationToken token)
    {
        await using var command = identity.DataSource.CreateCommand("SELECT iam.revoke_password_reset(@hash)");
        command.Parameters.AddWithValue("hash", tokenHash);
        await command.ExecuteNonQueryAsync(token);
    }
}
