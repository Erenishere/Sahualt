using Npgsql;
using SahulatAI.Application.Features.Catalog;

namespace SahulatAI.Infrastructure.Persistence;

public sealed class PostgresVendorProductOperations(
    NpgsqlDataSource reader, CatalogWriterDataSource? writer = null) : IVendorProductOperations
{
    private const string Membership = """
        EXISTS (SELECT 1 FROM iam.vendor_memberships m
            JOIN iam.users u ON u.id = m.user_id JOIN catalog.vendors v ON v.id = m.vendor_id
            WHERE m.vendor_id = @vendor_id AND m.user_id = @user_id
              AND m.status = 'active' AND u.status = 'active' AND v.status = 'active')
        """;

    public async Task<ProductReadiness?> GetReadinessAsync(Guid userId, Guid vendorId, Guid productId,
        CancellationToken cancellationToken)
    {
        var sql = $"""
            SELECT p.status,
              (SELECT count(*)::int FROM catalog.product_variants pv
               JOIN catalog.listings l ON l.variant_id = pv.id
               JOIN inventory.inventory_balances b ON b.listing_id = l.id
               WHERE pv.product_id = p.id AND pv.status = 'active' AND l.status = 'active'
                 AND p.status = 'published' AND l.price > 0 AND l.currency IS NOT NULL
                 AND l.availability = 'in_stock' AND b.on_hand_quantity - COALESCE(b.reserved_quantity, 0) > 0),
              (SELECT count(*)::int FROM catalog.product_variants pv
               JOIN catalog.listings l ON l.variant_id = pv.id
               LEFT JOIN inventory.inventory_balances b ON b.listing_id = l.id
               WHERE pv.product_id = p.id AND pv.status = 'active' AND l.status IN ('draft', 'active')
                 AND b.on_hand_quantity IS NULL),
              (SELECT count(*)::int FROM catalog.product_images im
               WHERE im.product_id = p.id AND im.status = 'active' AND im.archived_at IS NULL),
              (SELECT count(*)::int FROM catalog.product_images im
               JOIN search.experimental_fashionclip_image_index_v1 e ON e.image_id = im.id
               WHERE im.product_id = p.id AND im.status = 'active' AND im.archived_at IS NULL AND e.status = 'ready'),
              (SELECT count(*)::int FROM catalog.product_images im
               LEFT JOIN search.experimental_fashionclip_image_index_v1 e ON e.image_id = im.id
               WHERE im.product_id = p.id AND im.status = 'active' AND im.archived_at IS NULL
                 AND (e.status IS NULL OR e.status IN ('pending', 'processing'))),
              (SELECT count(*)::int FROM catalog.product_images im
               JOIN search.experimental_fashionclip_image_index_v1 e ON e.image_id = im.id
               WHERE im.product_id = p.id AND im.status = 'active' AND im.archived_at IS NULL AND e.status = 'failed'),
              now()
            FROM catalog.products p WHERE p.id = @product_id AND p.vendor_id = @vendor_id
              AND p.status <> 'archived' AND {Membership}
            """;
        await using var command = reader.CreateCommand(sql);
        Scope(command, userId, vendorId, productId);
        await using var row = await command.ExecuteReaderAsync(cancellationToken);
        return await row.ReadAsync(cancellationToken)
            ? new ProductReadiness(row.GetString(0), row.GetInt32(1), row.GetInt32(2), row.GetInt32(3),
                row.GetInt32(4), row.GetInt32(5), row.GetInt32(6), row.GetFieldValue<DateTimeOffset>(7))
            : null;
    }

    public async Task<bool> TransitionAsync(Guid userId, Guid vendorId, Guid productId, string action,
        CancellationToken cancellationToken)
    {
        if (writer is null) throw new CatalogWriteUnavailableException();
        var target = ProductLifecycle.Target(action) ?? throw new ArgumentException("Invalid action.");
        var sql = $"""
            WITH updated AS (
                UPDATE catalog.products p SET status = @target,
                    archived_at = CASE WHEN @target = 'archived' THEN now() ELSE NULL END,
                    updated_by_user_id = @user_id, updated_at = now()
                WHERE p.id = @product_id AND p.vendor_id = @vendor_id AND {Membership}
                  AND EXISTS (SELECT 1 FROM iam.vendor_memberships m
                    WHERE m.user_id = @user_id AND m.vendor_id = @vendor_id
                      AND m.status = 'active' AND m.role IN ('owner', 'manager'))
                  AND p.status = ANY(@source_statuses)
                RETURNING p.id
            ), audited AS (
                INSERT INTO audit.audit_log(actor_user_id, vendor_id, entity_type, entity_id, action, after_data)
                SELECT @user_id, @vendor_id, 'product', id, 'product.' || @action,
                       jsonb_build_object('status', @target) FROM updated
            ) SELECT id FROM updated
            """;
        await using var command = writer.DataSource.CreateCommand(sql);
        Scope(command, userId, vendorId, productId);
        command.Parameters.AddWithValue("action", action);
        command.Parameters.AddWithValue("target", target);
        command.Parameters.AddWithValue("source_statuses", ProductLifecycle.SourceStatuses(action));
        return await command.ExecuteScalarAsync(cancellationToken) is Guid;
    }

    private static void Scope(NpgsqlCommand command, Guid userId, Guid vendorId, Guid productId)
    {
        command.Parameters.AddWithValue("user_id", userId);
        command.Parameters.AddWithValue("vendor_id", vendorId);
        command.Parameters.AddWithValue("product_id", productId);
    }
}
