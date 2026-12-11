using Microsoft.AspNetCore.DataProtection;
using Npgsql;
using SahulatAI.Application.Features.Marketplace;
using SahulatAI.Infrastructure.ML;
using SahulatAI.Infrastructure.Persistence;

namespace SahulatAI.UnitTests;

[Collection("Postgres integration")]
public sealed class FashionClipSearchPagingTests
{
    [Fact]
    public async Task ExpiredCursorIsRejectedBeforeLookingUpTheEncoder()
    {
        var encoder = new TestEncoder();
        var dataProtection = new EphemeralDataProtectionProvider();
        var search = new PostgresFashionClipCatalogSearchService(null!, encoder, dataProtection);
        var expired = dataProtection.CreateProtector("SahulatAI.ExperimentalFashionClip.SearchCursor.v1")
            .ToTimeLimitedDataProtector().Protect("expired", DateTimeOffset.UtcNow.AddMinutes(-1));

        await Assert.ThrowsAsync<FashionClipCursorException>(() => search.ContinueAsync(expired, default));
        Assert.Equal(0, encoder.IdentityCalls);
    }

    [PostgresIntegrationFact]
    [Trait("Category", "PostgresIntegration")]
    public async Task ContinuationUsesStableTiesAndRejectsAChangedRankedSet()
    {
        await using var fixture = await PhaseOneCommerceRegressionTests.Fixture.CreateAsync();
        await using var admin = NpgsqlDataSource.Create(Environment.GetEnvironmentVariable("SAHULAT_PHASE1_TEST_ADMIN_CONNECTION")!);
        var products = Enumerable.Range(0, 4).Select(_ => Guid.NewGuid()).Order().ToArray();
        var variants = products.Select(_ => Guid.NewGuid()).ToArray();
        var listings = products.Select(_ => Guid.NewGuid()).ToArray();
        var images = products.Select(_ => Guid.NewGuid()).ToArray();
        var encoder = new TestEncoder();
        var search = new PostgresFashionClipCatalogSearchService(fixture.RuntimeDataSource, encoder, new EphemeralDataProtectionProvider());
        try
        {
            await using (var seed = admin.CreateCommand("""
                INSERT INTO catalog.products (id, vendor_id, name, description, status, published_at)
                SELECT id, @vendor, 'Paging fixture', 'Isolated paging fixture', 'published', now() FROM unnest(@ids) id;
                INSERT INTO catalog.product_variants (id, product_id, variant_code, status, is_default)
                SELECT variant, product, 'paging', 'active', true FROM unnest(@variants, @ids) AS seed(variant, product);
                INSERT INTO catalog.listings (id, variant_id, price, currency, availability, status)
                SELECT listing, variant, 1000, 'PKR', 'in_stock', 'active' FROM unnest(@listings, @variants) AS seed(listing, variant);
                INSERT INTO inventory.inventory_balances (listing_id, on_hand_quantity)
                SELECT listing, CASE WHEN listing = @excluded THEN 0 ELSE 5 END FROM unnest(@listings) listing;
                INSERT INTO catalog.product_images (id, product_id, storage_key, mime_type, width, height, sha256, status, is_primary)
                SELECT image, product, 'paging-fixture/' || image::text, 'image/png', 16, 16, repeat('a', 64), 'active', true
                FROM unnest(@images, @ids) AS seed(image, product);
                UPDATE search.experimental_fashionclip_image_index_v1
                SET embedding = @embedding::public.vector, status = 'ready', embedding_version = @version
                WHERE image_id = ANY(@images);
                """))
            {
                seed.Parameters.AddWithValue("vendor", fixture.Vendor);
                seed.Parameters.AddWithValue("ids", products);
                seed.Parameters.AddWithValue("variants", variants);
                seed.Parameters.AddWithValue("listings", listings);
                seed.Parameters.AddWithValue("images", images);
                seed.Parameters.AddWithValue("excluded", listings[^1]);
                seed.Parameters.AddWithValue("version", TestEncoder.Version);
                seed.Parameters.AddWithValue("embedding", "[1," + string.Join(',', Enumerable.Repeat("0", 511)) + "]");
                await seed.ExecuteNonQueryAsync();
            }

            var first = await search.SearchImageAsync([1], "image/png", null, $"regression-{fixture.Vendor:D}", 1,
                new PublicCatalogSearchFilters(MinimumPrice: 950, MaximumPrice: 1100, Currency: "PKR"), default);
            Assert.Equal(3, first.TotalCount);
            Assert.Equal(products[0], Assert.Single(first.Results).Product.ProductId);
            var cursor = Assert.IsType<string>(first.NextCursor);
            await Assert.ThrowsAsync<FashionClipCursorException>(() => search.ContinueAsync("tampered-" + cursor, default));

            await using (var updatePrice = admin.CreateCommand("UPDATE catalog.listings SET price = 1050 WHERE id = @id"))
            {
                updatePrice.Parameters.AddWithValue("id", listings[1]);
                await updatePrice.ExecuteNonQueryAsync();
            }

            var second = await search.ContinueAsync(cursor, default);
            var match = Assert.Single(second.Results);
            Assert.Equal(products[1], match.Product.ProductId);
            Assert.Equal(1050, match.Product.StartingPrice);
            Assert.Equal(3, second.TotalCount);
            Assert.Equal(match, Assert.Single((await search.ContinueAsync(cursor, default)).Results));
            var last = await search.ContinueAsync(Assert.IsType<string>(second.NextCursor), default);
            Assert.Equal(products[2], Assert.Single(last.Results).Product.ProductId);
            Assert.Null(last.NextCursor);
            Assert.Equal(1, encoder.ImageCalls);

            await using var stockout = admin.CreateCommand("UPDATE inventory.inventory_balances SET on_hand_quantity = 0 WHERE listing_id = @id");
            stockout.Parameters.AddWithValue("id", listings[2]);
            await stockout.ExecuteNonQueryAsync();
            await Assert.ThrowsAsync<FashionClipCursorException>(() => search.ContinueAsync(cursor, default));
        }
        finally
        {
            await using var cleanup = admin.CreateCommand("""
                DELETE FROM catalog.product_images WHERE id = ANY(@images);
                DELETE FROM inventory.inventory_balances WHERE listing_id = ANY(@listings);
                DELETE FROM catalog.listings WHERE id = ANY(@listings);
                DELETE FROM catalog.product_variants WHERE id = ANY(@variants);
                DELETE FROM catalog.products WHERE id = ANY(@ids);
                """);
            cleanup.Parameters.AddWithValue("images", images);
            cleanup.Parameters.AddWithValue("listings", listings);
            cleanup.Parameters.AddWithValue("variants", variants);
            cleanup.Parameters.AddWithValue("ids", products);
            await cleanup.ExecuteNonQueryAsync();
        }
    }

    private sealed class TestEncoder : IFashionClipEmbeddingClient
    {
        public const string Version = "paging-fixture-v1";
        public int ImageCalls { get; private set; }
        public int IdentityCalls { get; private set; }

        public Task<FashionClipEmbeddingIdentity> GetIdentityAsync(CancellationToken cancellationToken)
        {
            IdentityCalls++;
            return Task.FromResult(new FashionClipEmbeddingIdentity("fashionclip", Version, 512));
        }

        public Task<FashionClipEmbedding> EmbedTextAsync(string text, CancellationToken cancellationToken) => throw new NotSupportedException();

        public Task<FashionClipEmbedding> EmbedImageAsync(byte[] image, string mediaType, CancellationToken cancellationToken)
        {
            ImageCalls++;
            var unit = new float[512];
            unit[0] = 1;
            return Task.FromResult(new FashionClipEmbedding("fashionclip", Version, unit.Length, unit));
        }
    }
}
