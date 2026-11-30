using Npgsql;
using NpgsqlTypes;
using SahulatAI.Application.Features.Marketplace;

namespace SahulatAI.Infrastructure.Persistence;

public sealed class PostgresVendorSettingsStore(
    NpgsqlDataSource dataSource, CatalogWriterDataSource? writer = null) : IVendorSettingsStore
{
    public async Task<VendorStoreProfile?> GetAsync(Guid userId, Guid vendorId,
        CancellationToken cancellationToken)
    {
        const string sql = """
            SELECT v.id, v.display_name, v.slug, v.description, v.allow_customer_offers,
                v.city,v.logo_url,v.banner_url,v.policies
            FROM catalog.vendors v
            JOIN iam.vendor_memberships m ON m.vendor_id = v.id
            JOIN iam.users u ON u.id = m.user_id
            WHERE v.id = @vendor_id AND v.status = 'active' AND m.user_id = @user_id
              AND m.status = 'active' AND u.status = 'active'
            """;
        await using var command = dataSource.CreateCommand(sql);
        command.Parameters.AddWithValue("user_id", userId);
        command.Parameters.AddWithValue("vendor_id", vendorId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        if (!await reader.ReadAsync(cancellationToken)) return null;
        string? Text(int column) => reader.IsDBNull(column) ? null : reader.GetString(column);
        return new VendorStoreProfile(reader.GetGuid(0), reader.GetString(1), reader.GetString(2),
            Text(3), reader.GetBoolean(4), new StorefrontDetails(Text(5), Text(6), Text(7), Text(8)));
    }

    public async Task<CommerceWriteResult> UpdateAsync(Guid userId, Guid vendorId,
        UpdateVendorStoreProfile profile, CancellationToken cancellationToken)
    {
        if (writer is null) throw new CommerceUnavailableException();
        const string sql = """
            WITH updated AS (
                UPDATE catalog.vendors v SET display_name = @display_name,
                    description = @description, allow_customer_offers = @allow_offers,
                    city = CASE WHEN @write_details THEN @city ELSE v.city END,
                    logo_url = CASE WHEN @write_details THEN @logo_url ELSE v.logo_url END,
                    banner_url = CASE WHEN @write_details THEN @banner_url ELSE v.banner_url END,
                    policies = CASE WHEN @write_details THEN @policies ELSE v.policies END,
                    updated_at = now()
                WHERE v.id = @vendor_id AND v.status = 'active' AND EXISTS (
                    SELECT 1 FROM iam.users u JOIN iam.vendor_memberships m ON m.user_id = u.id
                    WHERE u.id = @user_id AND u.status = 'active' AND m.vendor_id = v.id
                      AND m.status = 'active' AND m.role IN ('owner', 'manager')
                ) RETURNING v.id
            ), audited AS (
                INSERT INTO audit.audit_log (actor_user_id, vendor_id, entity_type, entity_id, action, after_data)
                SELECT @user_id, @vendor_id, 'vendor', id, 'vendor.settings_updated',
                       jsonb_build_object('allowCustomerOffers', @allow_offers)
                FROM updated
            ) SELECT id FROM updated
            """;
        await using var command = writer.DataSource.CreateCommand(sql);
        command.Parameters.AddWithValue("user_id", userId);
        command.Parameters.AddWithValue("vendor_id", vendorId);
        command.Parameters.AddWithValue("display_name", profile.DisplayName);
        command.Parameters.Add("description", NpgsqlDbType.Text).Value =
            (object?)profile.Description ?? DBNull.Value;
        command.Parameters.AddWithValue("allow_offers", profile.AllowCustomerOffers);
        command.Parameters.AddWithValue("write_details", profile.Details is not null);
        command.Parameters.Add("city", NpgsqlDbType.Text).Value = (object?)profile.Details?.City ?? DBNull.Value;
        command.Parameters.Add("logo_url", NpgsqlDbType.Text).Value = (object?)profile.Details?.LogoUrl ?? DBNull.Value;
        command.Parameters.Add("banner_url", NpgsqlDbType.Text).Value = (object?)profile.Details?.BannerUrl ?? DBNull.Value;
        command.Parameters.Add("policies", NpgsqlDbType.Text).Value = (object?)profile.Details?.Policies ?? DBNull.Value;
        return await command.ExecuteScalarAsync(cancellationToken) is Guid
            ? CommerceWriteResult.Updated : CommerceWriteResult.NotFound;
    }
}

public sealed class UnavailableVendorSettingsStore : IVendorSettingsStore
{
    public Task<VendorStoreProfile?> GetAsync(Guid userId, Guid vendorId,
        CancellationToken cancellationToken) => Task.FromException<VendorStoreProfile?>(new CommerceUnavailableException());
    public Task<CommerceWriteResult> UpdateAsync(Guid userId, Guid vendorId,
        UpdateVendorStoreProfile profile, CancellationToken cancellationToken) =>
        Task.FromException<CommerceWriteResult>(new CommerceUnavailableException());
}
