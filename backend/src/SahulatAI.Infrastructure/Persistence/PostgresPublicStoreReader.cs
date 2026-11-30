using Npgsql;
using SahulatAI.Application.Features.Marketplace;

namespace SahulatAI.Infrastructure.Persistence;

public sealed class PostgresPublicStoreReader(NpgsqlDataSource reader) : IPublicStoreReader
{
    public async Task<PublicStoreProfile?> GetAsync(string slug, CancellationToken cancellationToken)
    {
        if (!StoreRules.ValidSlug(slug)) return null;
        await using var command = reader.CreateCommand("""
            SELECT v.id, v.display_name, v.slug, v.description, v.allow_customer_offers,
                v.city,v.logo_url,v.banner_url,v.policies,
                reviews.average,reviews.total,COALESCE(f.follower_count,0)
            FROM catalog.vendors v
            LEFT JOIN LATERAL (
                SELECT round(avg(r.rating),2) AS average,count(*) AS total
                FROM catalog.public_product_reviews r WHERE r.vendor_id=v.id
            ) reviews ON true
            LEFT JOIN catalog.public_store_follow_counts f ON f.vendor_id=v.id
            WHERE v.slug = @slug AND v.status = 'active'
            """);
        command.Parameters.AddWithValue("slug", slug);
        await using var row = await command.ExecuteReaderAsync(cancellationToken);
        if (!await row.ReadAsync(cancellationToken)) return null;
        string? Text(int column) => row.IsDBNull(column) ? null : row.GetString(column);
        return new PublicStoreProfile(row.GetGuid(0), row.GetString(1), row.GetString(2),
            Text(3), row.GetBoolean(4), new StorefrontDetails(Text(5), Text(6), Text(7), Text(8)),
            row.IsDBNull(9) ? null : row.GetDecimal(9), row.GetInt64(10), row.GetInt64(11));
    }
}
