using Npgsql;
using NpgsqlTypes;
using SahulatAI.Application.Features.Marketplace;

namespace SahulatAI.Infrastructure.Persistence;

public sealed class PostgresPublicReviewReader(NpgsqlDataSource dataSource) : IPublicReviewReader
{
    public async Task<PublicReviewPage?> GetAsync(Guid? productId, string? storeSlug, int? rating,
        string sort, Guid? after, int limit, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand("""
            WITH target AS (
                SELECT v.id AS vendor_id FROM catalog.vendors v
                WHERE v.status='active' AND (
                    (@product IS NULL AND v.slug=@store) OR EXISTS (
                        SELECT 1 FROM catalog.products p
                        WHERE p.id=@product AND p.vendor_id=v.id AND p.status='published' AND p.archived_at IS NULL
                    )
                )
            ), eligible AS (
                SELECT r.*, CASE @sort WHEN 'highest' THEN r.rating WHEN 'lowest' THEN -r.rating ELSE 0 END AS priority
                FROM catalog.public_product_reviews r
                JOIN target t ON t.vendor_id=r.vendor_id
                WHERE @product IS NULL OR r.product_id=@product
            ), summary AS (
                SELECT round(avg(rating), 2) AS average, count(*) AS review_count FROM eligible
            ), anchor AS (
                SELECT priority, created_at, id FROM eligible
                WHERE id=@after AND (@rating IS NULL OR rating=@rating)
            ), page AS (
                SELECT e.* FROM eligible e
                WHERE (@rating IS NULL OR e.rating=@rating) AND (@after IS NULL OR EXISTS (
                    SELECT 1 FROM anchor a WHERE (e.priority,e.created_at,e.id)<(a.priority,a.created_at,a.id)
                ))
                ORDER BY e.priority DESC,e.created_at DESC,e.id DESC LIMIT @take
            )
            SELECT s.average,s.review_count,p.id,p.product_id,p.product_name,p.rating,p.body,p.created_at
            FROM target CROSS JOIN summary s LEFT JOIN page p ON true
            ORDER BY p.priority DESC,p.created_at DESC,p.id DESC
            """);
        command.Parameters.Add("product", NpgsqlDbType.Uuid).Value = (object?)productId ?? DBNull.Value;
        command.Parameters.Add("store", NpgsqlDbType.Text).Value = (object?)storeSlug ?? DBNull.Value;
        command.Parameters.Add("rating", NpgsqlDbType.Integer).Value = (object?)rating ?? DBNull.Value;
        command.Parameters.Add("after", NpgsqlDbType.Uuid).Value = (object?)after ?? DBNull.Value;
        command.Parameters.AddWithValue("sort", sort);
        command.Parameters.AddWithValue("take", limit + 1);

        await using var row = await command.ExecuteReaderAsync(cancellationToken);
        if (!await row.ReadAsync(cancellationToken)) return null;
        decimal? average = row.IsDBNull(0) ? null : row.GetDecimal(0);
        var count = row.GetInt64(1);
        var items = new List<PublicReview>();
        do
        {
            if (!row.IsDBNull(2))
                items.Add(new PublicReview(row.GetGuid(2), row.GetGuid(3), row.GetString(4),
                    row.GetInt32(5), row.GetString(6), row.GetFieldValue<DateTimeOffset>(7)));
        } while (await row.ReadAsync(cancellationToken));
        var next = items.Count > limit ? items[limit - 1].ReviewId : (Guid?)null;
        if (next is not null) items.RemoveAt(limit);
        return new PublicReviewPage(average, count, items, next);
    }
}
