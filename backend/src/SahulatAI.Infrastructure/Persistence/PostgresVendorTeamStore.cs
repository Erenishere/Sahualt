using Npgsql;
using SahulatAI.Application.Features.Marketplace;

namespace SahulatAI.Infrastructure.Persistence;

public sealed class PostgresVendorTeamStore(CatalogWriterDataSource? writer = null) : IVendorTeamStore
{
    private const string Owner = """
        EXISTS (SELECT 1 FROM iam.vendor_memberships own
          JOIN iam.users actor ON actor.id = own.user_id
          JOIN catalog.vendors store ON store.id = own.vendor_id
          WHERE own.vendor_id = @vendor_id AND own.user_id = @user_id AND own.role = 'owner'
            AND own.status = 'active' AND actor.status = 'active' AND store.status = 'active')
        """;

    private NpgsqlDataSource DataSource => writer?.DataSource ?? throw new CommerceUnavailableException();

    public async Task<IReadOnlyList<VendorTeamMember>?> GetAsync(Guid actorId, Guid vendorId, CancellationToken cancellationToken)
    {
        await using var authorized = Command($"SELECT {Owner}", actorId, vendorId);
        if (await authorized.ExecuteScalarAsync(cancellationToken) is not true) return null;
        await using var command = Command($"""
            SELECT u.id, u.display_name, m.role, m.status
            FROM iam.vendor_memberships m JOIN iam.users u ON u.id = m.user_id
            WHERE m.vendor_id = @vendor_id AND {Owner} ORDER BY m.role, u.display_name, u.id LIMIT 100
            """, actorId, vendorId);
        await using var rows = await command.ExecuteReaderAsync(cancellationToken);
        var members = new List<VendorTeamMember>();
        while (await rows.ReadAsync(cancellationToken))
            members.Add(new(rows.GetGuid(0), rows.GetString(1), rows.GetString(2), rows.GetString(3)));
        return members;
    }

    public async Task<bool> InviteAsync(Guid actorId, Guid vendorId, string email, string role, CancellationToken cancellationToken)
    {
        if (!VendorTeamRules.AssignableRole(role)) throw new ArgumentException("Invalid role.");
        // The authenticated recipient accepts through their account. No bearer invitation URL is needed.
        await using var command = Command($"""
            WITH invited AS (
              INSERT INTO iam.vendor_memberships(vendor_id, user_id, role, status)
              SELECT @vendor_id, recipient.id, @role, 'pending' FROM iam.users recipient
              WHERE recipient.email_normalized = @email AND recipient.status = 'active' AND {Owner}
              ON CONFLICT(vendor_id, user_id) DO UPDATE SET role = EXCLUDED.role, status = 'pending', updated_at = now()
                WHERE vendor_memberships.role <> 'owner' AND (vendor_memberships.status = 'revoked'
                  OR (vendor_memberships.status = 'pending' AND vendor_memberships.updated_at <= now() - interval '7 days'))
              RETURNING user_id
            ), logged AS (
              INSERT INTO audit.audit_log(actor_user_id, vendor_id, entity_type, entity_id, action, after_data)
              SELECT @user_id, @vendor_id, 'vendor_member', user_id, 'team.invited', jsonb_build_object('role', @role) FROM invited
            ) SELECT {Owner}
            """, actorId, vendorId);
        command.Parameters.AddWithValue("email", email.Trim().ToLowerInvariant());
        command.Parameters.AddWithValue("role", role);
        // Deliberately do not reveal whether an account with this email exists.
        return await command.ExecuteScalarAsync(cancellationToken) is true;
    }

    public async Task<bool> UpdateAsync(Guid actorId, Guid vendorId, Guid memberId, string role, bool revoke, CancellationToken cancellationToken)
    {
        if (!VendorTeamRules.AssignableRole(role)) throw new ArgumentException("Invalid role.");
        await using var command = Command($"""
            WITH changed AS (
              UPDATE iam.vendor_memberships m SET role = @role,
                status = CASE WHEN @revoke THEN 'revoked' ELSE m.status END, updated_at = now()
              WHERE m.vendor_id = @vendor_id AND m.user_id = @member_id AND m.role <> 'owner'
                AND m.status IN ('pending', 'active', 'suspended') AND {Owner}
              RETURNING m.user_id
            ), logged AS (
              INSERT INTO audit.audit_log(actor_user_id, vendor_id, entity_type, entity_id, action, after_data)
              SELECT @user_id, @vendor_id, 'vendor_member', user_id, 'team.updated',
                jsonb_build_object('role', @role, 'revoked', @revoke) FROM changed
            ) SELECT user_id FROM changed
            """, actorId, vendorId);
        command.Parameters.AddWithValue("member_id", memberId);
        command.Parameters.AddWithValue("role", role);
        command.Parameters.AddWithValue("revoke", revoke);
        return await command.ExecuteScalarAsync(cancellationToken) is Guid;
    }

    public async Task<IReadOnlyList<VendorInvitation>> InvitationsAsync(Guid userId, CancellationToken cancellationToken)
    {
        await using var command = Command("""
            SELECT v.id, v.display_name, m.role, m.updated_at + interval '7 days'
            FROM iam.vendor_memberships m JOIN catalog.vendors v ON v.id = m.vendor_id
            JOIN iam.users u ON u.id = m.user_id
            WHERE m.user_id = @user_id AND m.status = 'pending' AND m.role <> 'owner'
              AND v.status = 'active' AND u.status = 'active' AND m.updated_at > now() - interval '7 days'
            ORDER BY m.updated_at DESC LIMIT 100
            """, userId, Guid.Empty);
        await using var rows = await command.ExecuteReaderAsync(cancellationToken);
        var items = new List<VendorInvitation>();
        while (await rows.ReadAsync(cancellationToken))
            items.Add(new(rows.GetGuid(0), rows.GetString(1), rows.GetString(2), rows.GetFieldValue<DateTimeOffset>(3)));
        return items;
    }

    public async Task<bool> RespondAsync(Guid userId, Guid vendorId, bool accept, CancellationToken cancellationToken)
    {
        await using var command = Command("""
            WITH changed AS (
              UPDATE iam.vendor_memberships m SET status = @status, updated_at = now()
              WHERE m.user_id = @user_id AND m.vendor_id = @vendor_id AND m.status = 'pending'
                AND m.role <> 'owner' AND m.updated_at > now() - interval '7 days'
                AND EXISTS (SELECT 1 FROM catalog.vendors v WHERE v.id = m.vendor_id AND v.status = 'active')
                AND EXISTS (SELECT 1 FROM iam.users u WHERE u.id = m.user_id AND u.status = 'active')
              RETURNING user_id
            ), logged AS (
              INSERT INTO audit.audit_log(actor_user_id, vendor_id, entity_type, entity_id, action, after_data)
              SELECT @user_id, @vendor_id, 'vendor_member', user_id, 'team.responded',
                     jsonb_build_object('status', @status) FROM changed
            ) SELECT user_id FROM changed
            """, userId, vendorId);
        command.Parameters.AddWithValue("status", accept ? "active" : "revoked");
        return await command.ExecuteScalarAsync(cancellationToken) is Guid;
    }

    private NpgsqlCommand Command(string sql, Guid userId, Guid vendorId)
    {
        var command = DataSource.CreateCommand(sql);
        command.Parameters.AddWithValue("user_id", userId);
        command.Parameters.AddWithValue("vendor_id", vendorId);
        return command;
    }
}
