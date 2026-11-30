using Npgsql;
using SahulatAI.Application.Features.Marketplace;

namespace SahulatAI.Infrastructure.Persistence;

public sealed class PostgresVendorStoreSetupReader(NpgsqlDataSource reader) : IVendorStoreSetupReader
{
    public async Task<VendorStoreSetup?> GetAsync(Guid userId, Guid vendorId, CancellationToken cancellationToken)
    {
        await using var command = reader.CreateCommand("""
            SELECT btrim(v.display_name) <> '' AND btrim(COALESCE(v.description, '')) <> '',
              (SELECT count(*)::int FROM catalog.products p WHERE p.vendor_id = v.id AND p.status <> 'archived'),
              (SELECT count(*)::int FROM catalog.products p WHERE p.vendor_id = v.id AND p.status = 'published'),
              (SELECT count(*)::int FROM catalog.products p
               JOIN catalog.product_variants pv ON pv.product_id = p.id
               JOIN catalog.listings l ON l.variant_id = pv.id
               JOIN inventory.inventory_balances b ON b.listing_id = l.id
               WHERE p.vendor_id = v.id AND p.status = 'published' AND pv.status = 'active'
                 AND l.status = 'active' AND l.price > 0 AND l.currency IS NOT NULL
                 AND l.availability = 'in_stock' AND b.on_hand_quantity - COALESCE(b.reserved_quantity, 0) > 0),
              (SELECT count(*)::int FROM catalog.products p
               JOIN catalog.product_images im ON im.product_id = p.id
               JOIN search.experimental_fashionclip_image_index_v1 e ON e.image_id = im.id
               WHERE p.vendor_id = v.id AND p.status <> 'archived' AND im.status = 'active'
                 AND im.archived_at IS NULL AND e.status = 'ready'),
              (SELECT count(*)::int FROM catalog.products p
               JOIN catalog.product_images im ON im.product_id = p.id
               JOIN search.experimental_fashionclip_image_index_v1 e ON e.image_id = im.id
               WHERE p.vendor_id = v.id AND p.status <> 'archived' AND im.status = 'active'
                 AND im.archived_at IS NULL AND e.status = 'failed'), now()
            FROM catalog.vendors v WHERE v.id = @vendor_id AND v.status = 'active' AND EXISTS (
              SELECT 1 FROM iam.vendor_memberships m JOIN iam.users u ON u.id = m.user_id
              WHERE m.vendor_id = v.id AND m.user_id = @user_id AND m.status = 'active' AND u.status = 'active')
            """);
        command.Parameters.AddWithValue("user_id", userId);
        command.Parameters.AddWithValue("vendor_id", vendorId);
        await using var row = await command.ExecuteReaderAsync(cancellationToken);
        return await row.ReadAsync(cancellationToken)
            ? new VendorStoreSetup(row.GetBoolean(0), row.GetInt32(1), row.GetInt32(2), row.GetInt32(3),
                row.GetInt32(4), row.GetInt32(5), row.GetFieldValue<DateTimeOffset>(6)) : null;
    }
}
