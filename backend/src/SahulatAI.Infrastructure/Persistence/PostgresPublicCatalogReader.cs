using Amazon.S3;
using Npgsql;
using NpgsqlTypes;
using SahulatAI.Application.Features.Catalog;
using SahulatAI.Application.Features.Marketplace;

namespace SahulatAI.Infrastructure.Persistence;

public sealed class PostgresPublicCatalogReader(
    NpgsqlDataSource reader,
    IProductImageObjectStore? imageStore) : IPublicCatalogReader
{
    public async Task<PublicProductPage> SearchAsync(string? query, string? category,
        string? vendorSlug, Guid? after, int limit, PublicCatalogSearchFilters? filters,
        CancellationToken cancellationToken)
    {
        var appliedSort = filters?.Sort ?? "relevance";
        var orderBy = appliedSort switch
        {
            "relevance" => "e.product_id",
            "price_asc" => "e.price, e.product_id",
            "price_desc" => "e.price DESC, e.product_id",
            "newest" => "e.published_at DESC NULLS LAST, e.product_id",
            _ => throw new ArgumentException("Unsupported catalog sort.", nameof(filters))
        };
        var sql = $"""
            WITH eligible AS (
            SELECT p.id AS product_id, p.name AS product_name, v.id AS vendor_id,
                   v.display_name AS vendor_name, v.slug AS vendor_slug, c.name AS category_name,
                   priced.price, priced.currency, priced.availability,
                   CASE WHEN priced.on_hand_quantity IS NULL THEN NULL
                        ELSE priced.on_hand_quantity - priced.reserved_quantity END AS available_stock,
                   v.allow_customer_offers AND priced.allow_customer_offers AS allows_offers,
                   image.id AS image_id, priced.listing_id, priced.variant_id, priced.color, priced.size,
                   p.published_at
            FROM catalog.products p
            JOIN catalog.vendors v ON v.id = p.vendor_id
            LEFT JOIN catalog.categories c ON c.id = p.category_id AND c.status = 'active'
            JOIN LATERAL (
                SELECT l.price, l.currency, l.availability, l.allow_customer_offers,
                       i.on_hand_quantity, COALESCE(i.reserved_quantity, 0) AS reserved_quantity,
                       l.id AS listing_id, pv.id AS variant_id,
                       COALESCE(variant_color.display_value, pv.color) AS color,
                       COALESCE(variant_size.display_value, pv.size) AS size
                FROM catalog.product_variants pv
                JOIN catalog.listings l ON l.variant_id = pv.id
                LEFT JOIN inventory.inventory_balances i ON i.listing_id = l.id
                LEFT JOIN LATERAL (
                    SELECT option.display_value
                    FROM catalog.variant_attribute_values value
                    JOIN catalog.attribute_definitions definition ON definition.id = value.attribute_id
                    JOIN catalog.attribute_options option ON option.id = value.option_id
                    WHERE value.variant_id = pv.id AND definition.attribute_key = 'color'
                      AND option.status = 'active'
                    LIMIT 1
                ) variant_color ON true
                LEFT JOIN LATERAL (
                    SELECT option.display_value
                    FROM catalog.variant_attribute_values value
                    JOIN catalog.attribute_definitions definition ON definition.id = value.attribute_id
                    JOIN catalog.attribute_options option ON option.id = value.option_id
                    WHERE value.variant_id = pv.id AND definition.attribute_key = 'size'
                      AND option.status = 'active'
                    LIMIT 1
                ) variant_size ON true
                WHERE pv.product_id = p.id AND pv.status = 'active'
                  AND l.status = 'active' AND l.price IS NOT NULL AND l.currency IS NOT NULL
                  AND (@minimum_price::numeric IS NULL OR
                       (l.currency = @price_currency AND l.price >= @minimum_price))
                  AND (@maximum_price::numeric IS NULL OR
                       (l.currency = @price_currency AND l.price <= @maximum_price))
                  AND l.currency = @price_currency
                  AND l.availability = 'in_stock' AND i.on_hand_quantity IS NOT NULL
                  AND i.on_hand_quantity - COALESCE(i.reserved_quantity, 0) > 0
                  AND NOT EXISTS (
                      SELECT 1
                      FROM (
                          SELECT requested.attribute_key, array_agg(DISTINCT requested.option_key) AS option_keys
                          FROM unnest(@attribute_keys::text[], @attribute_values::text[])
                               AS requested(attribute_key, option_key)
                          GROUP BY requested.attribute_key
                      ) requested
                      WHERE NOT (
                          EXISTS (
                              SELECT 1
                              FROM catalog.category_attributes ca
                              JOIN catalog.attribute_definitions ad ON ad.id = ca.attribute_id
                              JOIN catalog.attribute_options ao ON ao.attribute_id = ad.id
                              WHERE ca.category_id = p.category_id AND ca.filterable
                                AND ad.status = 'active' AND ad.attribute_key = requested.attribute_key
                                AND ao.option_key = ANY(requested.option_keys) AND ao.status = 'active'
                                AND (
                                    ((ca.value_scope = 'variant' OR ca.value_scope = 'either')
                                     AND EXISTS (
                                         SELECT 1 FROM catalog.variant_attribute_values vav
                                         WHERE vav.variant_id = pv.id AND vav.attribute_id = ad.id
                                           AND vav.option_id = ao.id
                                     ))
                                    OR ((ca.value_scope = 'product' OR ca.value_scope = 'either')
                                        AND (ca.value_scope <> 'either' OR NOT EXISTS (
                                            SELECT 1 FROM catalog.variant_attribute_values override_value
                                            WHERE override_value.variant_id = pv.id
                                              AND override_value.attribute_id = ad.id
                                        ))
                                        AND EXISTS (
                                            SELECT 1 FROM catalog.product_attribute_values pav
                                            WHERE pav.product_id = p.id AND pav.attribute_id = ad.id
                                              AND pav.option_id = ao.id
                                        ))
                                )
                          )
                      )
                  )
                ORDER BY l.price, l.id
                LIMIT 1
            ) priced ON true
            LEFT JOIN LATERAL (
                SELECT pi.id FROM catalog.product_images pi
                WHERE pi.product_id = p.id AND pi.status = 'active' AND pi.archived_at IS NULL
                ORDER BY (pi.variant_id IS NULL) DESC, pi.is_primary DESC, pi.sort_order, pi.id LIMIT 1
            ) image ON true
            WHERE p.status = 'published' AND p.archived_at IS NULL AND v.status = 'active'
              AND priced.currency = @price_currency
              AND (@query::text IS NULL OR p.name ILIKE '%' || @query || '%'
                   OR p.description ILIKE '%' || @query || '%'
                   OR v.display_name ILIKE '%' || @query || '%')
              AND (@category::text IS NULL OR @category_id::uuid IS NOT NULL
                   OR lower(c.name) = lower(@category) OR lower(c.slug) = lower(@category))
              AND (@category_id::uuid IS NULL OR EXISTS (
                  WITH RECURSIVE descendants(id) AS (
                      SELECT id FROM catalog.categories WHERE id = @category_id
                      UNION
                      SELECT child.id FROM catalog.categories child
                      JOIN descendants parent ON child.parent_id = parent.id
                      WHERE child.status = 'active'
                  )
                  SELECT 1 FROM descendants WHERE descendants.id = p.category_id
              ))
              AND (@vendor_slug::text IS NULL OR v.slug = @vendor_slug)
            ), ranked AS (
                SELECT e.*, row_number() OVER (ORDER BY {orderBy}) AS position
                FROM eligible e
            ), page AS (
                SELECT * FROM ranked
                WHERE @after::uuid IS NULL OR position > (
                    SELECT position FROM ranked WHERE product_id = @after
                )
                ORDER BY position LIMIT @limit_plus_one
            )
            SELECT page.product_id, page.product_name, page.vendor_id, page.vendor_name,
                   page.vendor_slug, page.category_name, page.price, page.currency, page.availability,
                   page.available_stock, page.allows_offers, page.image_id,
                   page.listing_id, page.variant_id, page.color, page.size, totals.total_count
            FROM (SELECT count(*) AS total_count FROM eligible) totals
            LEFT JOIN page ON true
            ORDER BY page.position
            """;
        await using var command = reader.CreateCommand(sql);
        command.Parameters.Add("after", NpgsqlDbType.Uuid).Value = (object?)after ?? DBNull.Value;
        command.Parameters.Add("query", NpgsqlDbType.Text).Value = (object?)NullIfBlank(query) ?? DBNull.Value;
        command.Parameters.Add("category", NpgsqlDbType.Text).Value = (object?)NullIfBlank(category) ?? DBNull.Value;
        command.Parameters.Add("vendor_slug", NpgsqlDbType.Text).Value = (object?)NullIfBlank(vendorSlug) ?? DBNull.Value;
        command.Parameters.Add("category_id", NpgsqlDbType.Uuid).Value =
            (object?)filters?.CategoryId ?? DBNull.Value;
        command.Parameters.Add("minimum_price", NpgsqlDbType.Numeric).Value =
            (object?)filters?.MinimumPrice ?? DBNull.Value;
        command.Parameters.Add("maximum_price", NpgsqlDbType.Numeric).Value =
            (object?)filters?.MaximumPrice ?? DBNull.Value;
        command.Parameters.AddWithValue("price_currency", filters?.Currency ?? "PKR");
        command.Parameters.Add("attribute_keys", NpgsqlDbType.Array | NpgsqlDbType.Text).Value =
            (filters?.Attributes ?? []).Select(filter => filter.AttributeKey).ToArray();
        command.Parameters.Add("attribute_values", NpgsqlDbType.Array | NpgsqlDbType.Text).Value =
            (filters?.Attributes ?? []).Select(filter => filter.OptionKey).ToArray();
        command.Parameters.AddWithValue("limit_plus_one", limit + 1);
        await using var result = await command.ExecuteReaderAsync(cancellationToken);
        var products = new List<PublicProductSummary>();
        long totalCount = 0;
        while (await result.ReadAsync(cancellationToken))
        {
            totalCount = result.GetInt64(16);
            if (result.IsDBNull(0)) continue;
            products.Add(new PublicProductSummary(
                result.GetGuid(0), result.GetString(1), result.GetGuid(2), result.GetString(3),
                result.GetString(4), result.IsDBNull(5) ? null : result.GetString(5),
                result.GetDecimal(6), result.GetString(7), result.GetString(8),
                result.IsDBNull(9) ? null : result.GetInt32(9), result.GetBoolean(10),
                result.IsDBNull(11) ? null : result.GetGuid(11),
                result.GetGuid(12), result.GetGuid(13),
                result.IsDBNull(14) ? null : result.GetString(14),
                result.IsDBNull(15) ? null : result.GetString(15)));
        }
        var hasMore = products.Count > limit;
        if (hasMore) products.RemoveAt(products.Count - 1);
        return new PublicProductPage(products, hasMore ? products[^1].ProductId : null, totalCount, appliedSort);
    }

    public async Task<IReadOnlyList<PublicProductSummary>> ListSummariesByProductIdsAsync(
        IReadOnlyList<Guid> productIds, CancellationToken cancellationToken)
    {
        if (productIds.Count == 0) return [];
        const string sql = """
            SELECT p.id, p.name, v.id, v.display_name, v.slug, c.name,
                   priced.price, priced.currency, priced.availability,
                   CASE WHEN priced.on_hand_quantity IS NULL THEN NULL
                        ELSE priced.on_hand_quantity - priced.reserved_quantity END,
                   v.allow_customer_offers AND priced.allow_customer_offers,
                   image.id,
                   array_position(@product_ids::uuid[], p.id) AS ord
            FROM catalog.products p
            JOIN catalog.vendors v ON v.id = p.vendor_id
            LEFT JOIN catalog.categories c ON c.id = p.category_id AND c.status = 'active'
            JOIN LATERAL (
                SELECT l.price, l.currency, l.availability, l.allow_customer_offers,
                       i.on_hand_quantity, COALESCE(i.reserved_quantity, 0) AS reserved_quantity
                FROM catalog.product_variants pv
                JOIN catalog.listings l ON l.variant_id = pv.id
                LEFT JOIN inventory.inventory_balances i ON i.listing_id = l.id
                WHERE pv.product_id = p.id AND pv.status = 'active'
                  AND l.status = 'active' AND l.price IS NOT NULL AND l.currency IS NOT NULL
                  AND l.availability = 'in_stock' AND i.on_hand_quantity IS NOT NULL
                  AND i.on_hand_quantity - COALESCE(i.reserved_quantity, 0) > 0
                ORDER BY l.price, l.id
                LIMIT 1
            ) priced ON true
            LEFT JOIN LATERAL (
                SELECT pi.id FROM catalog.product_images pi
                WHERE pi.product_id = p.id AND pi.status = 'active' AND pi.archived_at IS NULL
                ORDER BY (pi.variant_id IS NULL) DESC, pi.is_primary DESC, pi.sort_order, pi.id LIMIT 1
            ) image ON true
            WHERE p.id = ANY(@product_ids)
              AND p.status = 'published' AND p.archived_at IS NULL AND v.status = 'active'
            ORDER BY ord
            """;
        await using var command = reader.CreateCommand(sql);
        command.Parameters.AddWithValue("product_ids", productIds.ToArray());
        await using var result = await command.ExecuteReaderAsync(cancellationToken);
        var products = new List<PublicProductSummary>();
        while (await result.ReadAsync(cancellationToken))
            products.Add(new PublicProductSummary(
                result.GetGuid(0), result.GetString(1), result.GetGuid(2), result.GetString(3),
                result.GetString(4), result.IsDBNull(5) ? null : result.GetString(5),
                result.GetDecimal(6), result.GetString(7), result.GetString(8),
                result.IsDBNull(9) ? null : result.GetInt32(9), result.GetBoolean(10),
                result.IsDBNull(11) ? null : result.GetGuid(11)));
        return products;
    }

    public async Task<PublicProductDetails?> GetAsync(Guid productId, Guid? preferredListingId,
        CancellationToken cancellationToken)
    {
        const string productSql = """
            SELECT p.id, p.name, p.description, v.id, v.display_name, v.slug,
                   v.description, v.allow_customer_offers, c.name, image.id
            FROM catalog.products p
            JOIN catalog.vendors v ON v.id = p.vendor_id
            LEFT JOIN catalog.categories c ON c.id = p.category_id AND c.status = 'active'
            LEFT JOIN LATERAL (
                SELECT pi.id FROM catalog.product_images pi
                WHERE pi.product_id = p.id AND pi.status = 'active' AND pi.archived_at IS NULL
                ORDER BY (pi.variant_id IS NULL) DESC, pi.is_primary DESC, pi.sort_order, pi.id LIMIT 1
            ) image ON true
            WHERE p.id = @product_id AND p.status = 'published' AND p.archived_at IS NULL
              AND v.status = 'active'
              AND EXISTS (
                  SELECT 1 FROM catalog.product_variants pv
                  JOIN catalog.listings l ON l.variant_id = pv.id
                  WHERE pv.product_id = p.id AND pv.status = 'active' AND l.status = 'active'
                    AND l.price IS NOT NULL AND l.currency IS NOT NULL
                    AND l.availability IN ('in_stock', 'preorder', 'unavailable')
              )
            """;
        await using var command = reader.CreateCommand(productSql);
        command.Parameters.AddWithValue("product_id", productId);
        Guid vendorId;
        string name;
        string description;
        string vendorName;
        string vendorSlug;
        string? vendorDescription;
        bool vendorAllowsOffers;
        string? category;
        Guid? imageId;
        await using (var result = await command.ExecuteReaderAsync(cancellationToken))
        {
            if (!await result.ReadAsync(cancellationToken)) return null;
            name = result.GetString(1);
            description = result.GetString(2);
            vendorId = result.GetGuid(3);
            vendorName = result.GetString(4);
            vendorSlug = result.GetString(5);
            vendorDescription = result.IsDBNull(6) ? null : result.GetString(6);
            vendorAllowsOffers = result.GetBoolean(7);
            category = result.IsDBNull(8) ? null : result.GetString(8);
            imageId = result.IsDBNull(9) ? null : result.GetGuid(9);
        }

        const string listingsSql = """
            SELECT l.id, pv.id, pv.variant_code, pv.sku, pv.color, pv.size,
                   l.price, l.currency, l.availability,
                   CASE WHEN i.on_hand_quantity IS NULL THEN NULL
                        ELSE i.on_hand_quantity - i.reserved_quantity END,
                   l.allow_customer_offers
            FROM catalog.product_variants pv
            JOIN catalog.listings l ON l.variant_id = pv.id
            LEFT JOIN inventory.inventory_balances i ON i.listing_id = l.id
            WHERE pv.product_id = @product_id AND pv.status = 'active' AND l.status = 'active'
              AND l.price IS NOT NULL AND l.currency IS NOT NULL
              AND l.availability IN ('in_stock', 'preorder', 'unavailable')
            ORDER BY (l.id = @preferred_listing_id) DESC, pv.is_default DESC, l.price, l.id LIMIT 100
            """;
        await using var listingsCommand = reader.CreateCommand(listingsSql);
        listingsCommand.Parameters.AddWithValue("product_id", productId);
        listingsCommand.Parameters.AddWithValue("preferred_listing_id",
            (object?)preferredListingId ?? DBNull.Value);
        var listings = new List<PublicListing>();
        await using (var listingsResult = await listingsCommand.ExecuteReaderAsync(cancellationToken))
        {
            while (await listingsResult.ReadAsync(cancellationToken))
                listings.Add(new PublicListing(
                    listingsResult.GetGuid(0), listingsResult.GetGuid(1), listingsResult.GetString(2),
                    listingsResult.IsDBNull(3) ? null : listingsResult.GetString(3),
                    listingsResult.IsDBNull(4) ? null : listingsResult.GetString(4),
                    listingsResult.IsDBNull(5) ? null : listingsResult.GetString(5),
                    listingsResult.GetDecimal(6), listingsResult.GetString(7), listingsResult.GetString(8),
                    listingsResult.IsDBNull(9) ? null : listingsResult.GetInt32(9),
                    vendorAllowsOffers && listingsResult.GetBoolean(10)));
        }
        var images = await ReadPublicImagesAsync(productId, cancellationToken);
        var specifications = await ReadPublicSpecificationsAsync(productId, cancellationToken);
        return new PublicProductDetails(productId, name, description, vendorId, vendorName,
            vendorSlug, vendorDescription, category, imageId, listings, images, specifications);
    }

    public async Task<bool> WasArchivedAfterPublicationAsync(Guid productId, CancellationToken cancellationToken)
    {
        const string sql = """
            SELECT EXISTS (
                SELECT 1 FROM catalog.products p
                JOIN catalog.vendors v ON v.id = p.vendor_id AND v.status = 'active'
                WHERE p.id = @product_id AND p.status = 'archived' AND p.published_at IS NOT NULL
            )
            """;
        await using var command = reader.CreateCommand(sql);
        command.Parameters.AddWithValue("product_id", productId);
        return await command.ExecuteScalarAsync(cancellationToken) is true;
    }

    private async Task<IReadOnlyList<PublicProductImage>> ReadPublicImagesAsync(
        Guid productId, CancellationToken cancellationToken)
    {
        const string sql = """
            SELECT im.id FROM catalog.product_images im
            JOIN catalog.products p ON p.id = im.product_id
            JOIN catalog.vendors v ON v.id = p.vendor_id
            WHERE im.product_id = @product_id AND im.status = 'active' AND im.archived_at IS NULL
              AND p.status = 'published' AND p.archived_at IS NULL AND v.status = 'active'
            ORDER BY (im.variant_id IS NULL) DESC, im.is_primary DESC, im.sort_order, im.id
            """;
        await using var command = reader.CreateCommand(sql);
        command.Parameters.AddWithValue("product_id", productId);
        await using var result = await command.ExecuteReaderAsync(cancellationToken);
        var images = new List<PublicProductImage>();
        while (await result.ReadAsync(cancellationToken)) images.Add(new PublicProductImage(result.GetGuid(0)));
        return images;
    }

    private async Task<IReadOnlyList<PublicProductSpecification>> ReadPublicSpecificationsAsync(
        Guid productId, CancellationToken cancellationToken)
    {
        // Public display values only: raw proposals, private provenance and unconfirmed AI suggestions stay private.
        const string sql = """
            WITH public_values AS (
                SELECT p.id AS product_id, p.category_id, NULL::uuid AS variant_id,
                       val.attribute_id, val.option_id, val.text_value, val.number_value, val.boolean_value
                FROM catalog.products p
                JOIN catalog.product_attribute_values val ON val.product_id = p.id
                WHERE p.id = @product_id AND val.provenance <> 'ai_suggested'
                UNION ALL
                SELECT p.id, p.category_id, pv.id,
                       val.attribute_id, val.option_id, val.text_value, val.number_value, val.boolean_value
                FROM catalog.products p
                JOIN catalog.product_variants pv ON pv.product_id = p.id AND pv.status = 'active'
                JOIN catalog.variant_attribute_values val ON val.variant_id = pv.id
                WHERE p.id = @product_id AND val.provenance <> 'ai_suggested'
                  AND EXISTS (
                      SELECT 1 FROM catalog.listings l WHERE l.variant_id = pv.id AND l.status = 'active'
                        AND l.price IS NOT NULL AND l.currency IS NOT NULL
                        AND l.availability IN ('in_stock', 'preorder', 'unavailable')
                  )
            )
            SELECT ad.attribute_key, ad.display_name,
                   COALESCE(ao.display_value, val.text_value, val.number_value::text,
                       CASE val.boolean_value WHEN true THEN 'Yes' WHEN false THEN 'No' END),
                   val.variant_id
            FROM public_values val
            JOIN catalog.products p ON p.id = val.product_id
            JOIN catalog.vendors vendor ON vendor.id = p.vendor_id
            JOIN catalog.categories category ON category.id = val.category_id AND category.status = 'active'
            JOIN catalog.category_attributes ca ON ca.category_id = val.category_id AND ca.attribute_id = val.attribute_id
            JOIN catalog.attribute_definitions ad ON ad.id = val.attribute_id AND ad.status = 'active'
            LEFT JOIN catalog.attribute_options ao ON ao.id = val.option_id AND ao.attribute_id = ad.id AND ao.status = 'active'
            WHERE p.status = 'published' AND p.archived_at IS NULL AND vendor.status = 'active'
              AND ((val.variant_id IS NULL AND ca.value_scope IN ('product', 'either'))
                   OR (val.variant_id IS NOT NULL AND ca.value_scope IN ('variant', 'either')))
              AND ((val.option_id IS NOT NULL AND ao.id IS NOT NULL)
                   OR (val.option_id IS NULL AND NOT ad.is_controlled))
            ORDER BY ca.sort_order, ad.display_name, ad.attribute_key, val.variant_id NULLS FIRST
            """;
        await using var command = reader.CreateCommand(sql);
        command.Parameters.AddWithValue("product_id", productId);
        await using var result = await command.ExecuteReaderAsync(cancellationToken);
        var specifications = new List<PublicProductSpecification>();
        while (await result.ReadAsync(cancellationToken))
        {
            if (result.IsDBNull(2) || string.IsNullOrWhiteSpace(result.GetString(2))) continue;
            specifications.Add(new PublicProductSpecification(result.GetString(0), result.GetString(1),
                result.GetString(2), result.IsDBNull(3) ? null : result.GetGuid(3)));
        }
        return specifications;
    }

    public async Task<ProductImageContent?> GetImageAsync(Guid productId, Guid imageId,
        CancellationToken cancellationToken)
    {
        if (imageStore is null) return null;
        const string sql = """
            SELECT pi.storage_key, pi.mime_type
            FROM catalog.product_images pi
            JOIN catalog.products p ON p.id = pi.product_id
            JOIN catalog.vendors v ON v.id = p.vendor_id
            WHERE pi.id = @image_id AND pi.product_id = @product_id
              AND pi.status = 'active' AND pi.archived_at IS NULL
              AND p.status = 'published' AND p.archived_at IS NULL AND v.status = 'active'
            """;
        await using var command = reader.CreateCommand(sql);
        command.Parameters.AddWithValue("product_id", productId);
        command.Parameters.AddWithValue("image_id", imageId);
        string key;
        string mimeType;
        await using (var result = await command.ExecuteReaderAsync(cancellationToken))
        {
            if (!await result.ReadAsync(cancellationToken)) return null;
            key = result.GetString(0);
            mimeType = result.GetString(1);
        }
        try { return new ProductImageContent(await imageStore.GetAsync(key, cancellationToken), mimeType); }
        catch (AmazonS3Exception error) when (error.StatusCode == System.Net.HttpStatusCode.NotFound)
        {
            return null;
        }
        catch (FileNotFoundException)
        {
            return null;
        }
    }

    private static string? NullIfBlank(string? value) =>
        string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}
