using System.Globalization;
using Microsoft.AspNetCore.DataProtection;
using Npgsql;
using NpgsqlTypes;
using SahulatAI.Application.Features.Marketplace;
using SahulatAI.Infrastructure.ML;

namespace SahulatAI.Infrastructure.Persistence;

public sealed class PostgresFashionClipCatalogSearchService(
    NpgsqlDataSource reader,
    IFashionClipEmbeddingClient embeddings,
    IDataProtectionProvider dataProtection) : IFashionClipCatalogSearchService
{
    private readonly FashionClipSearchCursorProtector cursors = new(dataProtection);

    public async Task<FashionClipCatalogSearchPage> ContinueAsync(string cursor, CancellationToken cancellationToken)
    {
        var (page, expiresAt) = cursors.Unprotect(cursor);
        var identity = await embeddings.GetIdentityAsync(cancellationToken);
        if (identity.EmbeddingVersion != page.Embedding.EmbeddingVersion || identity.Model != page.Embedding.Model ||
            identity.Dimension != page.Embedding.Values.Length)
            throw new FashionClipCursorException();
        return await SearchAsync(page.Embedding, null, page.Scope, page, expiresAt, cancellationToken);
    }

    public async Task<FashionClipCatalogSearchPage> SearchMultimodalAsync(
        string? query, byte[]? image, string? mediaType, bool reviewedVoice, string language,
        string? category, string? vendorSlug, int limit,
        PublicCatalogSearchFilters filters, CancellationToken cancellationToken)
    {
        if ((string.IsNullOrWhiteSpace(query) && image is null) ||
            (reviewedVoice && string.IsNullOrWhiteSpace(query)))
            throw new ArgumentException("Voice input requires reviewed query text.");
        var imageTask = image is null ? Task.FromResult<FashionClipEmbedding?>(null)
            : EmbedImageAsync();
        var textTask = EmbedTextAsync();
        await Task.WhenAll(imageTask, textTask);
        var (textEmbedding, combined) = await textTask;
        var fused = FashionClipFusion.Fuse(textEmbedding, await imageTask);
        var modalities = new List<string>();
        if (!string.IsNullOrWhiteSpace(query)) modalities.Add("text");
        if (image is not null) modalities.Add("image");
        if (reviewedVoice) modalities.Add("voice");
        return await FirstPageAsync(fused, combined, new(category, vendorSlug, limit, filters, [..modalities], language), cancellationToken);

        async Task<FashionClipEmbedding?> EmbedImageAsync() =>
            await embeddings.EmbedImageAsync(image!, mediaType!, cancellationToken);

        async Task<(FashionClipEmbedding?, string?)> EmbedTextAsync()
        {
            var combined = FashionClipFusion.CombineText(query, null);
            return (combined is null ? null : await embeddings.EmbedTextAsync(combined, cancellationToken),
                combined);
        }
    }

    public async Task<FashionClipCatalogSearchPage> SearchTextAsync(
        string query, string? category, string? vendorSlug, int limit,
        PublicCatalogSearchFilters filters, CancellationToken cancellationToken)
    {
        var embedding = await embeddings.EmbedTextAsync(query, cancellationToken);
        return await FirstPageAsync(embedding, query, new(category, vendorSlug, limit, filters, ["text"]), cancellationToken);
    }

    public async Task<FashionClipCatalogSearchPage> SearchImageAsync(
        byte[] image, string mediaType, string? category, string? vendorSlug, int limit,
        PublicCatalogSearchFilters filters, CancellationToken cancellationToken)
    {
        var embedding = await embeddings.EmbedImageAsync(image, mediaType, cancellationToken);
        return await FirstPageAsync(embedding, null, new(category, vendorSlug, limit, filters, ["image"]), cancellationToken);
    }

    private Task<FashionClipCatalogSearchPage> FirstPageAsync(FashionClipEmbedding embedding, string? query,
        FashionClipSearchScope scope, CancellationToken cancellationToken) =>
        SearchAsync(embedding, query, scope, null, DateTimeOffset.UtcNow + FashionClipSearchCursorProtector.Lifetime, cancellationToken);

    private async Task<FashionClipCatalogSearchPage> SearchAsync(
        FashionClipEmbedding embedding, string? query, FashionClipSearchScope scope,
        FashionClipSearchCursor? after, DateTimeOffset expiresAt, CancellationToken cancellationToken)
    {
        var limit = scope.Limit;
        if (limit is < 1 or > 50) throw new ArgumentOutOfRangeException(nameof(limit));
        var filters = scope.Filters;
        const string sql = """
            WITH eligible_listings AS (
                SELECT p.id AS product_id, p.name, v.id AS vendor_id, v.display_name AS vendor_name,
                       v.slug AS vendor_slug, c.name AS category_name,
                       l.id AS listing_id, pv.id AS variant_id, pv.color, pv.size,
                       l.price, l.currency, l.availability, i.on_hand_quantity,
                       COALESCE(i.reserved_quantity, 0) AS reserved_quantity,
                       v.allow_customer_offers AND l.allow_customer_offers AS allows_offers
                FROM catalog.products p
                JOIN catalog.vendors v ON v.id = p.vendor_id
                LEFT JOIN catalog.categories c ON c.id = p.category_id AND c.status = 'active'
                JOIN catalog.product_variants pv ON pv.product_id = p.id AND pv.status = 'active'
                JOIN catalog.listings l ON l.variant_id = pv.id AND l.status = 'active'
                LEFT JOIN inventory.inventory_balances i ON i.listing_id = l.id
                WHERE p.status = 'published' AND p.archived_at IS NULL AND v.status = 'active'
                  AND l.price IS NOT NULL AND l.currency IS NOT NULL
                  AND l.availability IN ('in_stock', 'preorder', 'unavailable')
                  AND (@category::text IS NULL OR lower(c.name) = lower(@category)
                       OR lower(c.slug) = lower(@category))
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
                  AND (@minimum_price::numeric IS NULL OR
                       (l.currency = @price_currency AND l.price >= @minimum_price))
                  AND (@maximum_price::numeric IS NULL OR
                       (l.currency = @price_currency AND l.price <= @maximum_price))
                  AND l.availability = 'in_stock' AND i.on_hand_quantity IS NOT NULL
                  AND i.on_hand_quantity - COALESCE(i.reserved_quantity, 0) > 0
                  AND NOT EXISTS (
                      SELECT 1
                      FROM (
                          SELECT requested.attribute_key,
                                 array_agg(DISTINCT requested.option_key) AS option_keys
                          FROM unnest(@attribute_keys::text[], @attribute_values::text[])
                               AS requested(attribute_key, option_key)
                          GROUP BY requested.attribute_key
                      ) requested
                      WHERE NOT EXISTS (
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
            ), eligible_products AS (
                SELECT DISTINCT product_id FROM eligible_listings
            ), image_scores AS (
                SELECT e.image_id, im.product_id,
                       e.embedding OPERATOR(public.<=>) @embedding::public.vector AS distance
                FROM search.experimental_fashionclip_image_index_v1 e
                JOIN catalog.product_images im ON im.id = e.image_id
                JOIN eligible_products ep ON ep.product_id = im.product_id
                WHERE e.status = 'ready' AND e.embedding_version = @embedding_version
                  AND im.status = 'active' AND im.archived_at IS NULL
            ), product_scores AS (
                SELECT product_id, 1 - min(distance) AS similarity,
                       (array_agg(image_id ORDER BY distance, image_id))[1] AS matched_image_id
                FROM image_scores
                GROUP BY product_id
            ), ranking AS (
                SELECT count(*)::int AS total_count,
                       encode(sha256(convert_to(coalesce(string_agg(product_id::text || matched_image_id::text ||
                           encode(float8send(similarity), 'hex'), '' ORDER BY product_id), ''), 'UTF8')), 'hex') AS revision
                FROM product_scores
            ), page_scores AS (
                SELECT product_id, similarity, matched_image_id FROM product_scores
                WHERE @after_product::uuid IS NULL OR similarity < @after_similarity::double precision
                   OR (similarity = @after_similarity::double precision AND product_id > @after_product::uuid)
                ORDER BY similarity DESC, product_id
                LIMIT @fetch_limit
            ), selected_listing AS (
                SELECT DISTINCT ON (l.product_id) l.*
                FROM eligible_listings l JOIN page_scores scores ON scores.product_id = l.product_id
                ORDER BY l.product_id, l.price, l.listing_id
            )
            SELECT listing.product_id, listing.name, listing.vendor_id, listing.vendor_name,
                   listing.vendor_slug, listing.category_name, listing.price, listing.currency,
                   listing.availability,
                   listing.on_hand_quantity - listing.reserved_quantity AS available_stock,
                   listing.allows_offers, scores.matched_image_id, listing.listing_id,
                   listing.variant_id, listing.color, listing.size, scores.similarity,
                   ranking.total_count, ranking.revision
            FROM ranking
            LEFT JOIN page_scores scores ON true
            LEFT JOIN selected_listing listing ON listing.product_id = scores.product_id
            ORDER BY scores.similarity DESC, listing.product_id
            """;
        await using var command = reader.CreateCommand(sql);
        command.Parameters.AddWithValue("embedding", FormatVector(embedding.Values));
        command.Parameters.AddWithValue("embedding_version", embedding.EmbeddingVersion);
        command.Parameters.Add("category", NpgsqlDbType.Text).Value = (object?)NullIfBlank(scope.Category) ?? DBNull.Value;
        command.Parameters.Add("category_id", NpgsqlDbType.Uuid).Value =
            (object?)filters.CategoryId ?? DBNull.Value;
        command.Parameters.Add("vendor_slug", NpgsqlDbType.Text).Value = (object?)NullIfBlank(scope.VendorSlug) ?? DBNull.Value;
        command.Parameters.Add("minimum_price", NpgsqlDbType.Numeric).Value =
            (object?)filters.MinimumPrice ?? DBNull.Value;
        command.Parameters.Add("maximum_price", NpgsqlDbType.Numeric).Value =
            (object?)filters.MaximumPrice ?? DBNull.Value;
        command.Parameters.AddWithValue("price_currency", filters.Currency ?? "PKR");
        command.Parameters.Add("attribute_keys", NpgsqlDbType.Array | NpgsqlDbType.Text).Value =
            (filters.Attributes ?? []).Select(item => item.AttributeKey).ToArray();
        command.Parameters.Add("attribute_values", NpgsqlDbType.Array | NpgsqlDbType.Text).Value =
            (filters.Attributes ?? []).Select(item => item.OptionKey).ToArray();
        command.Parameters.Add("after_product", NpgsqlDbType.Uuid).Value = (object?)after?.ProductId ?? DBNull.Value;
        command.Parameters.Add("after_similarity", NpgsqlDbType.Double).Value = (object?)after?.Similarity ?? DBNull.Value;
        command.Parameters.AddWithValue("fetch_limit", limit + 1);

        var results = new List<FashionClipProductResult>();
        var totalCount = 0;
        var revision = "";
        await using var rows = await command.ExecuteReaderAsync(cancellationToken);
        while (await rows.ReadAsync(cancellationToken))
        {
            totalCount = rows.GetInt32(17);
            revision = rows.GetString(18);
            if (after is not null && revision != after.Revision) throw new FashionClipCursorException();
            if (rows.IsDBNull(0)) break;
            var product = new PublicProductSummary(
                rows.GetGuid(0), rows.GetString(1), rows.GetGuid(2), rows.GetString(3),
                rows.GetString(4), rows.IsDBNull(5) ? null : rows.GetString(5),
                rows.GetDecimal(6), rows.GetString(7), rows.GetString(8),
                rows.GetInt32(9), rows.GetBoolean(10), rows.GetGuid(11),
                rows.GetGuid(12), rows.GetGuid(13),
                rows.IsDBNull(14) ? null : rows.GetString(14),
                rows.IsDBNull(15) ? null : rows.GetString(15));
            var similarity = rows.GetDouble(16);
            if (!double.IsFinite(similarity))
                throw new MlInferenceException("FashionCLIP search returned an invalid similarity.");
            results.Add(new FashionClipProductResult(product, product.PrimaryImageId!.Value, similarity));
        }
        string? nextCursor = null;
        if (results.Count > limit)
        {
            results.RemoveAt(limit);
            var last = results[^1];
            nextCursor = cursors.Protect(new(embedding, scope, revision, last.Similarity, last.Product.ProductId), expiresAt);
        }
        return new FashionClipCatalogSearchPage(
            embedding.Model, embedding.EmbeddingVersion, query, results, Modalities: scope.Modalities,
            Language: scope.Language, NextCursor: nextCursor, TotalCount: totalCount);
    }

    private static string FormatVector(float[] values) =>
        "[" + string.Join(',', values.Select(value => value.ToString("R", CultureInfo.InvariantCulture))) + "]";

    private static string? NullIfBlank(string? value) =>
        string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}
