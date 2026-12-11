using Npgsql;
using SahulatAI.Application.Features.Catalog;

namespace SahulatAI.Infrastructure.Persistence;

public sealed class PostgresProductVariantWriter(CatalogWriterDataSource writer) : IProductVariantWriter
{
    public async Task<CreatedProductVariant?> CreateAsync(
        Guid userId, Guid vendorId, Guid productId, CreateProductVariant request, CancellationToken cancellationToken)
    {
        const string sql = """
            WITH authorized AS (
                SELECT p.id, p.category_id
                FROM catalog.products p
                JOIN catalog.vendors v ON v.id = p.vendor_id
                JOIN iam.vendor_memberships m ON m.vendor_id = v.id
                JOIN iam.users u ON u.id = m.user_id
                WHERE p.id = @product_id AND p.vendor_id = @vendor_id AND p.status = 'draft'
                  AND u.id = @user_id AND u.status = 'active'
                  AND m.status = 'active' AND m.role IN ('owner', 'manager', 'staff')
                  AND v.status = 'active'
                FOR UPDATE OF p
            ), variant AS (
                INSERT INTO catalog.product_variants (product_id, variant_code, sku, color, size, status, is_default)
                SELECT p.id, @variant_code, @sku, @color, @size, 'active',
                       NOT EXISTS (
                           SELECT 1 FROM catalog.product_variants existing
                           WHERE existing.product_id = p.id AND existing.is_default
                             AND existing.archived_at IS NULL
                       )
                FROM authorized p
                RETURNING id
            ), variant_attributes AS (
                INSERT INTO catalog.variant_attribute_values (variant_id, attribute_id, option_id, provenance, verified_by_user_id)
                SELECT variant.id, definition.id, option.id, 'vendor_confirmed', @user_id
                FROM variant CROSS JOIN authorized p
                JOIN catalog.category_attributes attribute ON attribute.category_id = p.category_id
                  AND attribute.value_scope IN ('variant', 'either')
                JOIN catalog.attribute_definitions definition ON definition.id = attribute.attribute_id AND definition.status = 'active'
                JOIN (VALUES ('color', @color), ('size', @size)) AS selected(key, option_key) ON selected.key = definition.attribute_key
                JOIN catalog.attribute_options option ON option.attribute_id = definition.id
                  AND option.option_key = selected.option_key AND option.status = 'active'
            ), listing AS (
                INSERT INTO catalog.listings (
                    variant_id, price, currency, availability, allow_customer_offers, status
                )
                SELECT variant.id, @price, @currency, @availability, @allow_offers, 'draft'
                FROM variant
                RETURNING id, variant_id
            ), stock AS (
                INSERT INTO inventory.inventory_balances (listing_id, on_hand_quantity)
                SELECT id, @on_hand_quantity FROM listing
                WHERE @on_hand_quantity IS NOT NULL
                RETURNING listing_id
            )
            SELECT variant_id, id FROM listing
            """;
        await using var command = writer.DataSource.CreateCommand(sql);
        command.Parameters.AddWithValue("user_id", userId);
        command.Parameters.AddWithValue("vendor_id", vendorId);
        command.Parameters.AddWithValue("product_id", productId);
        command.Parameters.AddWithValue("variant_code", request.VariantCode);
        command.Parameters.Add("sku", NpgsqlTypes.NpgsqlDbType.Text).Value = (object?)request.Sku ?? DBNull.Value;
        command.Parameters.Add("color", NpgsqlTypes.NpgsqlDbType.Text).Value =
            (object?)request.Color ?? DBNull.Value;
        command.Parameters.Add("size", NpgsqlTypes.NpgsqlDbType.Text).Value =
            (object?)request.Size ?? DBNull.Value;
        command.Parameters.AddWithValue("price", request.Price);
        command.Parameters.AddWithValue("currency", request.Currency);
        command.Parameters.AddWithValue("availability", request.Availability);
        command.Parameters.AddWithValue("allow_offers", request.AllowCustomerOffers);
        command.Parameters.Add("on_hand_quantity", NpgsqlTypes.NpgsqlDbType.Integer).Value =
            (object?)request.OnHandQuantity ?? DBNull.Value;
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        return await reader.ReadAsync(cancellationToken)
            ? new CreatedProductVariant(reader.GetGuid(0), reader.GetGuid(1))
            : null;
    }
}

public sealed class UnavailableProductVariantWriter : IProductVariantWriter
{
    public Task<CreatedProductVariant?> CreateAsync(
        Guid userId, Guid vendorId, Guid productId, CreateProductVariant request, CancellationToken cancellationToken) =>
        throw new CatalogWriteUnavailableException();
}
