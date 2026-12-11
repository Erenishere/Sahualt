namespace SahulatAI.Infrastructure.Persistence;

// Both statements alias the product as p. Keep the write and readiness checks aligned.
internal static class CatalogPublicationSql
{
    internal const string HasValidDescription = "char_length(btrim(p.description)) BETWEEN 120 AND 500";

    internal const string HasCompleteListing = """
        EXISTS (
            SELECT 1 FROM catalog.product_variants v
            JOIN catalog.listings l ON l.variant_id = v.id
            JOIN inventory.inventory_balances b ON b.listing_id = l.id
            WHERE v.product_id = p.id AND v.is_default AND v.status = 'active'
              AND l.status IN ('draft', 'active') AND l.price IS NOT NULL AND l.currency IS NOT NULL
              AND l.availability <> 'unknown' AND b.on_hand_quantity IS NOT NULL
        )
        """;
}
