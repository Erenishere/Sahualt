using Npgsql;
using NpgsqlTypes;
using SahulatAI.Application.Features.Catalog;

namespace SahulatAI.Infrastructure.Persistence;

public sealed class PostgresProductCategoryWriter(CatalogWriterDataSource writer) : IProductCategoryWriter
{
    public async Task<bool> SetAsync(Guid userId, Guid vendorId, Guid productId, SetProductCategory request,
        CancellationToken cancellationToken)
    {
        var categoryId = request.CategoryId;
        await using var connection = await writer.DataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        const string lockProductSql = """
            SELECT p.category_id
            FROM catalog.products p
            JOIN catalog.vendors v ON v.id = p.vendor_id
            JOIN iam.vendor_memberships m ON m.vendor_id = v.id
            JOIN iam.users u ON u.id = m.user_id
            WHERE p.id = @product_id AND p.vendor_id = @vendor_id AND p.status = 'draft'
              AND p.archived_at IS NULL AND v.status = 'active'
              AND u.id = @user_id AND u.status = 'active'
              AND m.status = 'active' AND m.role IN ('owner', 'manager', 'staff')
              AND EXISTS (
                  SELECT 1 FROM catalog.categories c
                  WHERE c.id = @category_id AND c.status = 'active'
              )
            FOR UPDATE OF p
            """;
        await using var lockProduct = new NpgsqlCommand(lockProductSql, connection, transaction);
        AddScope(lockProduct, userId, vendorId, productId, categoryId);
        Guid? previousCategoryId;
        await using (var result = await lockProduct.ExecuteReaderAsync(cancellationToken))
        {
            if (!await result.ReadAsync(cancellationToken)) return false;
            previousCategoryId = result.IsDBNull(0) ? null : result.GetGuid(0);
        }

        if (previousCategoryId != categoryId)
        {
            const string deleteVariantValuesSql = """
                DELETE FROM catalog.variant_attribute_values value
                USING catalog.product_variants variant
                WHERE value.variant_id = variant.id AND variant.product_id = @product_id
                """;
            await using var deleteVariantValues = new NpgsqlCommand(deleteVariantValuesSql, connection, transaction);
            deleteVariantValues.Parameters.AddWithValue("product_id", productId);
            await deleteVariantValues.ExecuteNonQueryAsync(cancellationToken);

            const string deleteProductValuesSql = """
                DELETE FROM catalog.product_attribute_values WHERE product_id = @product_id
                """;
            await using var deleteProductValues = new NpgsqlCommand(deleteProductValuesSql, connection, transaction);
            deleteProductValues.Parameters.AddWithValue("product_id", productId);
            await deleteProductValues.ExecuteNonQueryAsync(cancellationToken);

            const string clearLegacyVariantValuesSql = """
                UPDATE catalog.product_variants
                SET color = NULL, size = NULL, updated_at = now()
                WHERE product_id = @product_id
                """;
            await using var clearLegacyVariantValues = new NpgsqlCommand(clearLegacyVariantValuesSql, connection, transaction);
            clearLegacyVariantValues.Parameters.AddWithValue("product_id", productId);
            await clearLegacyVariantValues.ExecuteNonQueryAsync(cancellationToken);
        }

        const string updateSql = """
            UPDATE catalog.products p
            SET category_id = @category_id, name = COALESCE(@name, p.name),
                description = COALESCE(@description, p.description), updated_by_user_id = @user_id, updated_at = now()
            WHERE p.id = @product_id AND p.vendor_id = @vendor_id AND p.status = 'draft'
              AND p.archived_at IS NULL
              AND EXISTS (
                  SELECT 1 FROM catalog.categories c
                  WHERE c.id = @category_id AND c.status = 'active'
              )
              AND EXISTS (
                  SELECT 1 FROM iam.users u
                  JOIN iam.vendor_memberships m ON m.user_id = u.id
                  JOIN catalog.vendors v ON v.id = m.vendor_id
                  WHERE u.id = @user_id AND m.vendor_id = @vendor_id
                    AND u.status = 'active' AND m.status = 'active' AND v.status = 'active'
                    AND m.role IN ('owner', 'manager', 'staff')
              )
            """;
        await using var update = new NpgsqlCommand(updateSql, connection, transaction);
        AddScope(update, userId, vendorId, productId, categoryId);
        update.Parameters.Add("name", NpgsqlDbType.Text).Value = (object?)request.Name ?? DBNull.Value;
        update.Parameters.Add("description", NpgsqlDbType.Text).Value = (object?)request.Description ?? DBNull.Value;
        if (await update.ExecuteNonQueryAsync(cancellationToken) != 1) return false;

        await transaction.CommitAsync(cancellationToken);
        return true;
    }

    private static void AddScope(NpgsqlCommand command, Guid userId, Guid vendorId,
        Guid productId, Guid categoryId)
    {
        command.Parameters.AddWithValue("user_id", userId);
        command.Parameters.AddWithValue("vendor_id", vendorId);
        command.Parameters.AddWithValue("product_id", productId);
        command.Parameters.AddWithValue("category_id", categoryId);
    }
}

public sealed class UnavailableProductCategoryWriter : IProductCategoryWriter
{
    public Task<bool> SetAsync(Guid userId, Guid vendorId, Guid productId, SetProductCategory request,
        CancellationToken cancellationToken) => throw new CatalogWriteUnavailableException();
}
