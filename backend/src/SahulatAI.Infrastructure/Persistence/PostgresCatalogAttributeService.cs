using System.Data;
using Npgsql;
using NpgsqlTypes;
using SahulatAI.Application.Features.Catalog;

namespace SahulatAI.Infrastructure.Persistence;

public sealed class PostgresCatalogAttributeService(
    NpgsqlDataSource readerDataSource,
    CatalogWriterDataSource? writer = null) : ICatalogAttributeService
{
    public async Task<IReadOnlyList<PublicCatalogCategory>> GetPublicCategoriesAsync(
        CancellationToken cancellationToken)
    {
        const string sql = """
            SELECT id, parent_id, name, slug
            FROM catalog.categories
            WHERE status = 'active'
            ORDER BY sort_order, name, id
            LIMIT 500
            """;
        await using var command = readerDataSource.CreateCommand(sql);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        var categories = new List<PublicCatalogCategory>();
        while (await reader.ReadAsync(cancellationToken))
            categories.Add(new PublicCatalogCategory(
                reader.GetGuid(0), reader.IsDBNull(1) ? null : reader.GetGuid(1),
                reader.GetString(2), reader.GetString(3)));
        return categories;
    }

    public async Task<Guid?> FindActiveCategoryIdAsync(string category, CancellationToken cancellationToken)
    {
        const string sql = """
            SELECT id FROM catalog.categories
            WHERE status = 'active'
              AND (lower(slug) = lower(@category) OR lower(name) = lower(@category))
            ORDER BY CASE WHEN lower(slug) = lower(@category) THEN 0 ELSE 1 END, id
            LIMIT 1
            """;
        await using var command = readerDataSource.CreateCommand(sql);
        command.Parameters.AddWithValue("category", category.Trim());
        var result = await command.ExecuteScalarAsync(cancellationToken);
        return result is Guid id ? id : null;
    }

    public async Task<IReadOnlyList<CatalogAttributeDefinition>> GetCategorySchemaAsync(
        Guid categoryId, CancellationToken cancellationToken)
    {
        const string definitionSql = """
            SELECT ad.id, ad.attribute_key, ad.display_name, ad.value_type, ad.is_controlled,
                   ca.value_scope, ca.required_for_publication, ca.filterable
            FROM catalog.category_attributes ca
            JOIN catalog.categories c ON c.id = ca.category_id
            JOIN catalog.attribute_definitions ad ON ad.id = ca.attribute_id
            WHERE c.id = @category_id AND c.status = 'active' AND ad.status = 'active'
            ORDER BY ca.sort_order, ad.display_name, ad.attribute_key
            """;
        await using var command = readerDataSource.CreateCommand(definitionSql);
        command.Parameters.AddWithValue("category_id", categoryId);
        var rows = new List<AttributeDefinitionRow>();
        await using (var result = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await result.ReadAsync(cancellationToken))
                rows.Add(new AttributeDefinitionRow(result.GetGuid(0), result.GetString(1),
                    result.GetString(2), result.GetString(3), result.GetBoolean(4), result.GetString(5),
                    result.GetBoolean(6), result.GetBoolean(7)));
        }
        if (rows.Count == 0) return [];

        const string optionSql = """
            SELECT attribute_id, option_key, display_value
            FROM catalog.attribute_options
            WHERE attribute_id = ANY(@attribute_ids) AND status = 'active'
            ORDER BY sort_order, display_value, option_key
            """;
        await using var optionCommand = readerDataSource.CreateCommand(optionSql);
        optionCommand.Parameters.AddWithValue("attribute_ids", rows.Select(row => row.Id).ToArray());
        var options = rows.ToDictionary(row => row.Id, _ => new List<CatalogAttributeOption>());
        await using (var result = await optionCommand.ExecuteReaderAsync(cancellationToken))
        {
            while (await result.ReadAsync(cancellationToken))
                options[result.GetGuid(0)].Add(new CatalogAttributeOption(
                    result.GetString(1), result.GetString(2)));
        }
        return rows.Select(row => new CatalogAttributeDefinition(
            row.Key, row.DisplayName, row.ValueType, row.IsControlled, row.Scope, row.Required, row.Filterable,
            options[row.Id])).ToArray();
    }

    public async Task<CatalogProductAttributeState?> GetProductAttributesAsync(
        Guid userId, Guid vendorId, Guid productId, CancellationToken cancellationToken)
    {
        const string productSql = """
            SELECT p.category_id
            FROM catalog.products p
            JOIN catalog.vendors v ON v.id = p.vendor_id
            JOIN iam.vendor_memberships m ON m.vendor_id = v.id
            JOIN iam.users u ON u.id = m.user_id
            WHERE p.id = @product_id AND p.vendor_id = @vendor_id
              AND p.status <> 'archived' AND p.archived_at IS NULL
              AND v.status = 'active' AND m.user_id = @user_id AND m.status = 'active'
              AND u.status = 'active'
            """;
        await using var productCommand = readerDataSource.CreateCommand(productSql);
        AddScope(productCommand, userId, vendorId, productId);
        var categoryValue = await productCommand.ExecuteScalarAsync(cancellationToken);
        if (categoryValue is null) return null;
        var categoryId = categoryValue is Guid id ? id : (Guid?)null;
        var definitions = categoryId is null
            ? []
            : await GetCategorySchemaAsync(categoryId.Value, cancellationToken);

        const string productValuesSql = """
            SELECT ad.attribute_key, ao.option_key, ao.display_value, v.text_value,
                   v.number_value, v.boolean_value, v.raw_value, v.provenance
            FROM catalog.product_attribute_values v
            JOIN catalog.attribute_definitions ad ON ad.id = v.attribute_id
            LEFT JOIN catalog.attribute_options ao ON ao.id = v.option_id
            WHERE v.product_id = @product_id
            ORDER BY ad.attribute_key
            """;
        var productValues = await ReadValuesAsync(productValuesSql, productId, cancellationToken);

        const string variantIdsSql = """
            SELECT id FROM catalog.product_variants
            WHERE product_id = @product_id AND status <> 'archived' AND archived_at IS NULL
            ORDER BY is_default DESC, id
            """;
        await using var variantsCommand = readerDataSource.CreateCommand(variantIdsSql);
        variantsCommand.Parameters.AddWithValue("product_id", productId);
        var variants = new List<Guid>();
        await using (var result = await variantsCommand.ExecuteReaderAsync(cancellationToken))
        {
            while (await result.ReadAsync(cancellationToken)) variants.Add(result.GetGuid(0));
        }

        const string variantValuesSql = """
            SELECT v.variant_id, ad.attribute_key, ao.option_key, ao.display_value,
                   v.text_value, v.number_value, v.boolean_value, v.raw_value, v.provenance
            FROM catalog.variant_attribute_values v
            JOIN catalog.product_variants pv ON pv.id = v.variant_id
            JOIN catalog.attribute_definitions ad ON ad.id = v.attribute_id
            LEFT JOIN catalog.attribute_options ao ON ao.id = v.option_id
            WHERE pv.product_id = @product_id
              AND pv.status <> 'archived' AND pv.archived_at IS NULL
            ORDER BY v.variant_id, ad.attribute_key
            """;
        await using var variantValuesCommand = readerDataSource.CreateCommand(variantValuesSql);
        variantValuesCommand.Parameters.AddWithValue("product_id", productId);
        var valuesByVariant = variants.ToDictionary(id => id, _ => new List<CatalogAttributeValue>());
        await using (var result = await variantValuesCommand.ExecuteReaderAsync(cancellationToken))
        {
            while (await result.ReadAsync(cancellationToken))
            {
                var variantId = result.GetGuid(0);
                valuesByVariant[variantId].Add(ReadValue(result, 1));
            }
        }
        return new CatalogProductAttributeState(categoryId, definitions, productValues,
            variants.Select(id => new VariantCatalogAttributeValues(id, valuesByVariant[id])).ToArray());
    }

    public async Task<CatalogAttributeSaveResult> SaveProductAttributesAsync(
        Guid userId, Guid vendorId, Guid productId, SaveCatalogProductAttributes request,
        CancellationToken cancellationToken)
    {
        if (writer is null) throw new CatalogWriteUnavailableException();
        if (request.ProductValues.Any(value => value is null) ||
            request.VariantValues.Any(variant => variant is null || variant.Values is null ||
                variant.Values.Any(value => value is null)) ||
            request.ProductValues.Count > 20 || request.VariantValues.Count > 100 ||
            request.VariantValues.Sum(item => item.Values.Count) > 1000)
            return new CatalogAttributeSaveResult(CatalogAttributeSaveStatus.InvalidValue,
                "The attribute request contains too many values.");

        await using var connection = await writer.DataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(IsolationLevel.ReadCommitted, cancellationToken);
        const string productSql = """
            SELECT p.category_id
            FROM catalog.products p
            JOIN catalog.vendors v ON v.id = p.vendor_id
            JOIN iam.vendor_memberships m ON m.vendor_id = v.id
            JOIN iam.users u ON u.id = m.user_id
            WHERE p.id = @product_id AND p.vendor_id = @vendor_id
              AND p.status IN ('draft', 'published', 'paused') AND p.archived_at IS NULL
              AND v.status = 'active' AND m.user_id = @user_id AND m.status = 'active'
              AND m.role IN ('owner', 'manager', 'staff') AND u.status = 'active'
            FOR UPDATE OF p
            """;
        await using var productCommand = new NpgsqlCommand(productSql, connection, transaction);
        AddScope(productCommand, userId, vendorId, productId);
        var categoryValue = await productCommand.ExecuteScalarAsync(cancellationToken);
        if (categoryValue is null)
            return new CatalogAttributeSaveResult(CatalogAttributeSaveStatus.ProductNotFound);
        if (categoryValue is not Guid categoryId)
            return new CatalogAttributeSaveResult(CatalogAttributeSaveStatus.InvalidCategory,
                "Select an active category before saving category attributes.");

        if (request.VariantValues.Select(item => item.VariantId).Distinct().Count() != request.VariantValues.Count ||
            request.ProductValues.Select(value => value.AttributeKey).Distinct(StringComparer.Ordinal).Count() != request.ProductValues.Count ||
            request.VariantValues.Any(item =>
                item.Values.Select(value => value.AttributeKey).Distinct(StringComparer.Ordinal).Count() != item.Values.Count))
            return new CatalogAttributeSaveResult(CatalogAttributeSaveStatus.InvalidValue,
                "An attribute may be supplied only once in each scope.");

        foreach (var item in request.VariantValues)
        {
            const string variantSql = """
                SELECT 1 FROM catalog.product_variants
                WHERE id = @variant_id AND product_id = @product_id
                  AND status <> 'archived' AND archived_at IS NULL
                """;
            await using var variantCommand = new NpgsqlCommand(variantSql, connection, transaction);
            variantCommand.Parameters.AddWithValue("variant_id", item.VariantId);
            variantCommand.Parameters.AddWithValue("product_id", productId);
            if (await variantCommand.ExecuteScalarAsync(cancellationToken) is null)
                return new CatalogAttributeSaveResult(CatalogAttributeSaveStatus.InvalidVariant,
                    "A variant does not belong to this product.");
        }

        var productRows = new List<ValidatedValue>();
        foreach (var value in request.ProductValues)
        {
            var validated = await ValidateValueAsync(connection, transaction, categoryId, value,
                "product", cancellationToken);
            if (validated is null)
                return new CatalogAttributeSaveResult(CatalogAttributeSaveStatus.InvalidValue,
                    $"Attribute '{value.AttributeKey}' is invalid for this category or has an invalid value.");
            productRows.Add(validated);
        }

        var variantRows = new List<(Guid VariantId, ValidatedValue Value)>();
        foreach (var variant in request.VariantValues)
        foreach (var value in variant.Values)
        {
            var validated = await ValidateValueAsync(connection, transaction, categoryId, value,
                "variant", cancellationToken);
            if (validated is null)
                return new CatalogAttributeSaveResult(CatalogAttributeSaveStatus.InvalidValue,
                    $"Attribute '{value.AttributeKey}' is invalid for this category or has an invalid value.");
            variantRows.Add((variant.VariantId, validated));
        }

        const string deleteProductSql = """
            DELETE FROM catalog.product_attribute_values WHERE product_id = @product_id
            """;
        await using (var deleteProduct = new NpgsqlCommand(deleteProductSql, connection, transaction))
        {
            deleteProduct.Parameters.AddWithValue("product_id", productId);
            await deleteProduct.ExecuteNonQueryAsync(cancellationToken);
        }
        const string deleteVariantSql = """
            DELETE FROM catalog.variant_attribute_values value
            USING catalog.product_variants variant
            WHERE value.variant_id = variant.id AND variant.product_id = @product_id
              AND variant.status <> 'archived' AND variant.archived_at IS NULL
            """;
        await using (var deleteVariants = new NpgsqlCommand(deleteVariantSql, connection, transaction))
        {
            deleteVariants.Parameters.AddWithValue("product_id", productId);
            await deleteVariants.ExecuteNonQueryAsync(cancellationToken);
        }

        foreach (var row in productRows)
            await InsertValueAsync(connection, transaction,
                "catalog.product_attribute_values", "product_id", productId, row, userId, cancellationToken);
        foreach (var row in variantRows)
            await InsertValueAsync(connection, transaction,
                "catalog.variant_attribute_values", "variant_id", row.VariantId, row.Value,
                userId, cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return new CatalogAttributeSaveResult(CatalogAttributeSaveStatus.Saved);
    }

    public async Task<bool> ValidateFiltersAsync(Guid? categoryId,
        IReadOnlyList<CatalogAttributeFilter> filters, CancellationToken cancellationToken)
    {
        if (filters.Count == 0) return true;
        if (categoryId is null || filters.Count > 12 ||
            filters.Any(filter => !CatalogAttributeRules.IsValidFilter(filter)) ||
            filters.Select(filter => $"{filter.AttributeKey}:{filter.OptionKey}")
                .Distinct(StringComparer.Ordinal).Count() != filters.Count)
            return false;
        const string sql = """
            SELECT NOT EXISTS (
                SELECT 1
                FROM unnest(@attribute_keys::text[], @option_keys::text[])
                     AS requested(attribute_key, option_key)
                WHERE NOT EXISTS (
                    SELECT 1
                    FROM catalog.category_attributes ca
                    JOIN catalog.attribute_definitions ad ON ad.id = ca.attribute_id
                    JOIN catalog.attribute_options ao ON ao.attribute_id = ad.id
                    JOIN catalog.categories c ON c.id = ca.category_id
                    WHERE c.id = @category_id AND c.status = 'active'
                      AND ca.filterable AND ad.status = 'active' AND ao.status = 'active'
                      AND ad.attribute_key = requested.attribute_key
                      AND ao.option_key = requested.option_key
                )
            )
            """;
        await using var command = readerDataSource.CreateCommand(sql);
        command.Parameters.AddWithValue("category_id", categoryId.Value);
        command.Parameters.Add("attribute_keys", NpgsqlDbType.Array | NpgsqlDbType.Text).Value =
            filters.Select(filter => filter.AttributeKey).ToArray();
        command.Parameters.Add("option_keys", NpgsqlDbType.Array | NpgsqlDbType.Text).Value =
            filters.Select(filter => filter.OptionKey).ToArray();
        return await command.ExecuteScalarAsync(cancellationToken) is true;
    }

    private async Task<ValidatedValue?> ValidateValueAsync(
        NpgsqlConnection connection, NpgsqlTransaction transaction, Guid categoryId,
        CatalogAttributeValueInput value, string requestedScope, CancellationToken cancellationToken)
    {
        const string sql = """
            SELECT ad.id, ad.value_type, ad.is_controlled, ca.value_scope, option.id
            FROM catalog.attribute_definitions ad
            JOIN catalog.category_attributes ca ON ca.attribute_id = ad.id
            JOIN catalog.categories c ON c.id = ca.category_id
            LEFT JOIN catalog.attribute_options option
              ON option.attribute_id = ad.id AND option.option_key = @option_key
             AND option.status = 'active'
            WHERE c.id = @category_id AND c.status = 'active'
              AND ad.attribute_key = @attribute_key AND ad.status = 'active'
            """;
        await using var command = new NpgsqlCommand(sql, connection, transaction);
        command.Parameters.AddWithValue("category_id", categoryId);
        command.Parameters.AddWithValue("attribute_key", value.AttributeKey);
        command.Parameters.Add("option_key", NpgsqlDbType.Text).Value =
            (object?)value.OptionKey ?? DBNull.Value;
        await using var result = await command.ExecuteReaderAsync(cancellationToken);
        if (!await result.ReadAsync(cancellationToken)) return null;
        var attributeId = result.GetGuid(0);
        var valueType = result.GetString(1);
        var controlled = result.GetBoolean(2);
        var scope = result.GetString(3);
        Guid? optionId = result.IsDBNull(4) ? null : result.GetGuid(4);
        if (!CatalogAttributeRules.IsScopeAllowed(scope, requestedScope) ||
            !CatalogAttributeRules.HasValidInputShape(value, valueType, controlled) ||
            (value.OptionKey is not null && optionId is null))
            return null;
        if (value.OptionKey is not null && valueType != "text") return null;
        return new ValidatedValue(attributeId, optionId, value);
    }

    private static async Task InsertValueAsync(
        NpgsqlConnection connection, NpgsqlTransaction transaction,
        string table, string ownerColumn, Guid ownerId, ValidatedValue row, Guid userId,
        CancellationToken cancellationToken)
    {
        var sql = $"""
            INSERT INTO {table} (
                {ownerColumn}, attribute_id, option_id, text_value, number_value,
                boolean_value, raw_value, provenance, verified_by_user_id
            ) VALUES (
                @owner_id, @attribute_id, @option_id, @text_value, @number_value,
                @boolean_value, @raw_value, @provenance, @verified_by_user_id
            )
            """;
        await using var command = new NpgsqlCommand(sql, connection, transaction);
        command.Parameters.AddWithValue("owner_id", ownerId);
        command.Parameters.AddWithValue("attribute_id", row.AttributeId);
        command.Parameters.Add("option_id", NpgsqlDbType.Uuid).Value = (object?)row.OptionId ?? DBNull.Value;
        command.Parameters.Add("text_value", NpgsqlDbType.Text).Value = (object?)row.Input.TextValue ?? DBNull.Value;
        command.Parameters.Add("number_value", NpgsqlDbType.Numeric).Value = (object?)row.Input.NumberValue ?? DBNull.Value;
        command.Parameters.Add("boolean_value", NpgsqlDbType.Boolean).Value = (object?)row.Input.BooleanValue ?? DBNull.Value;
        command.Parameters.Add("raw_value", NpgsqlDbType.Text).Value = (object?)row.Input.RawValue ?? DBNull.Value;
        command.Parameters.AddWithValue("provenance",
            row.Input.RawValue is null ? "vendor_confirmed" : "vendor_entered");
        command.Parameters.Add("verified_by_user_id", NpgsqlDbType.Uuid).Value =
            row.Input.RawValue is null ? userId : DBNull.Value;
        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    private async Task<IReadOnlyList<CatalogAttributeValue>> ReadValuesAsync(
        string sql, Guid productId, CancellationToken cancellationToken)
    {
        await using var command = readerDataSource.CreateCommand(sql);
        command.Parameters.AddWithValue("product_id", productId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        var values = new List<CatalogAttributeValue>();
        while (await reader.ReadAsync(cancellationToken)) values.Add(ReadValue(reader, 0));
        return values;
    }

    private static CatalogAttributeValue ReadValue(NpgsqlDataReader reader, int offset) =>
        new(reader.GetString(offset),
            reader.IsDBNull(offset + 1) ? null : reader.GetString(offset + 1),
            reader.IsDBNull(offset + 2) ? null : reader.GetString(offset + 2),
            reader.IsDBNull(offset + 3) ? null : reader.GetString(offset + 3),
            reader.IsDBNull(offset + 4) ? null : reader.GetDecimal(offset + 4),
            reader.IsDBNull(offset + 5) ? null : reader.GetBoolean(offset + 5),
            reader.IsDBNull(offset + 6) ? null : reader.GetString(offset + 6),
            reader.GetString(offset + 7));

    private static void AddScope(NpgsqlCommand command, Guid userId, Guid vendorId, Guid productId)
    {
        command.Parameters.AddWithValue("user_id", userId);
        command.Parameters.AddWithValue("vendor_id", vendorId);
        command.Parameters.AddWithValue("product_id", productId);
    }

    private sealed record AttributeDefinitionRow(
        Guid Id, string Key, string DisplayName, string ValueType, bool IsControlled, string Scope,
        bool Required, bool Filterable);

    private sealed record ValidatedValue(
        Guid AttributeId, Guid? OptionId, CatalogAttributeValueInput Input);
}
