using Microsoft.AspNetCore.Mvc;
using System.Net;
using System.Net.Http.Json;
using Npgsql;
using SahulatAI.Api.Controllers;
using SahulatAI.Application.Features.Marketplace;
using SahulatAI.Infrastructure.Persistence;

namespace SahulatAI.UnitTests;

[Collection("Postgres integration")]
public sealed class CatalogSearchPagingTests
{
    [Theory]
    [InlineData("")]
    [InlineData("rating")]
    [InlineData("price; DROP TABLE catalog.products")]
    public async Task UnsupportedSortIsRejectedBeforeDataAccess(string sort)
    {
        var controller = new MarketplaceController(null!, null!);
        Assert.IsType<BadRequestObjectResult>(await controller.Search(null, null, null, null, sort: sort));
    }

    [PostgresIntegrationFact]
    [Trait("Category", "PostgresIntegration")]
    public async Task VendorInventoryListingsPageThroughAllVariantsAndEnforceMembership()
    {
        await using var fixture = await PhaseOneCommerceRegressionTests.Fixture.CreateAsync();
        await using var admin = NpgsqlDataSource.Create(Environment.GetEnvironmentVariable("SAHULAT_PHASE1_TEST_ADMIN_CONNECTION")!);
        var extraIds = Enumerable.Range(0, 52).Select(_ => Guid.NewGuid()).ToArray();
        try
        {
            await using (var seed = admin.CreateCommand("""
                INSERT INTO catalog.listings (id, variant_id, availability, status)
                SELECT id, @variant, 'unknown', 'draft' FROM unnest(@ids::uuid[]) AS id
                """))
            {
                seed.Parameters.AddWithValue("variant", fixture.Variant);
                seed.Parameters.AddWithValue("ids", extraIds);
                await seed.ExecuteNonQueryAsync();
            }

            var reader = new PostgresVendorCatalogReader(fixture.RuntimeDataSource);
            var first = await reader.GetProductDetailsAsync(fixture.Owner, fixture.Vendor, fixture.Product, default);
            Assert.NotNull(first);
            Assert.Equal(50, first.Listings.Count);
            Assert.True(first.HasMoreListings);
            var second = await reader.GetProductDetailsAsync(fixture.Owner, fixture.Vendor, fixture.Product, default,
                first.Listings[^1].ListingId);
            Assert.NotNull(second);
            Assert.False(second.HasMoreListings);
            var allIds = first.Listings.Concat(second.Listings).Select(item => item.ListingId).ToArray();
            Assert.Equal(53, allIds.Length);
            Assert.Equal(53, allIds.Distinct().Count());
            Assert.True(extraIds.Append(fixture.Listing).ToHashSet().SetEquals(allIds));
            Assert.Contains(first.Listings.Concat(second.Listings), item => item.OnHandQuantity is null);
            Assert.Null(await reader.GetProductDetailsAsync(fixture.Buyer, fixture.Vendor, fixture.Product, default,
                first.Listings[^1].ListingId));
        }
        finally
        {
            await using var cleanup = admin.CreateCommand("DELETE FROM catalog.listings WHERE id = ANY(@ids)");
            cleanup.Parameters.AddWithValue("ids", extraIds);
            await cleanup.ExecuteNonQueryAsync();
        }
    }

    [PostgresIntegrationFact]
    [Trait("Category", "PostgresIntegration")]
    public async Task SortingAndExactCountCoverAllPagesAndExcludeUnavailableStock()
    {
        await using var fixture = await PhaseOneCommerceRegressionTests.Fixture.CreateAsync();
        await using var admin = NpgsqlDataSource.Create(Environment.GetEnvironmentVariable("SAHULAT_PHASE1_TEST_ADMIN_CONNECTION")!);
        var seed = new[]
        {
            new Product(500m, 5, 30), new Product(500m, 5, 10),
            new Product(1500m, 5, 20), new Product(100m, 0, 40)
        };
        var foreignCurrencyListing = Guid.NewGuid();
        try
        {
            foreach (var product in seed)
            {
                await using var command = admin.CreateCommand("""
                    INSERT INTO catalog.products (id, vendor_id, name, description, status, published_at, created_at)
                    VALUES (@product, @vendor, 'Catalog paging fixture', 'Explicit isolated test fixture', 'published', @published, @created);
                    INSERT INTO catalog.product_variants (id, product_id, variant_code, status, is_default)
                    VALUES (@variant, @product, 'paging', 'active', true);
                    INSERT INTO catalog.listings (id, variant_id, price, currency, availability, status)
                    VALUES (@listing, @variant, @price, 'PKR', 'in_stock', 'active');
                    INSERT INTO inventory.inventory_balances (listing_id, on_hand_quantity)
                    VALUES (@listing, @stock);
                    """);
                command.Parameters.AddWithValue("product", product.Id);
                command.Parameters.AddWithValue("vendor", fixture.Vendor);
                command.Parameters.AddWithValue("variant", product.Variant);
                command.Parameters.AddWithValue("listing", product.Listing);
                command.Parameters.AddWithValue("price", product.Price);
                command.Parameters.AddWithValue("stock", product.Stock);
                command.Parameters.AddWithValue("created", product.Created);
                command.Parameters.AddWithValue("published", product.Published);
                await command.ExecuteNonQueryAsync();
            }

            await using (var foreignCurrency = admin.CreateCommand("""
                INSERT INTO catalog.listings (id, variant_id, price, currency, availability, status)
                VALUES (@listing, @variant, 1, 'USD', 'in_stock', 'active');
                INSERT INTO inventory.inventory_balances (listing_id, on_hand_quantity) VALUES (@listing, 5);
                """))
            {
                foreignCurrency.Parameters.AddWithValue("listing", foreignCurrencyListing);
                foreignCurrency.Parameters.AddWithValue("variant", seed[0].Variant);
                await foreignCurrency.ExecuteNonQueryAsync();
            }

            var reader = new PostgresPublicCatalogReader(fixture.RuntimeDataSource, null);
            var vendorSlug = $"regression-{fixture.Vendor:D}";
            var eligible = seed.Where(item => item.Stock > 0).ToArray();
            var rankedIds = seed.Select(item => item.Id).Prepend(fixture.Product).Reverse().ToArray();
            var summaries = await reader.ListSummariesByProductIdsAsync(rankedIds, default);
            Assert.Equal(rankedIds.Where(id => id != seed[^1].Id), summaries.Select(item => item.ProductId));
            Assert.DoesNotContain(summaries, item => item.AvailableStock is null or <= 0);
            foreach (var sort in new[] { "relevance", "price_asc", "price_desc", "newest" })
            {
                var filters = new PublicCatalogSearchFilters(Currency: "PKR", InStock: false, Sort: sort);
                var loaded = new List<PublicProductSummary>();
                Guid? cursor = null;
                do
                {
                    var page = await reader.SearchAsync(null, null, vendorSlug, cursor, 1, filters, default);
                    Assert.Equal(4L, page.TotalCount);
                    Assert.Equal(sort, page.AppliedSort);
                    loaded.Add(Assert.Single(page.Items));
                    cursor = page.NextAfter;
                } while (cursor is not null && loaded.Count < 10);
                Assert.Equal(4, loaded.Count);
                Assert.Equal(4, loaded.Select(item => item.ProductId).Distinct().Count());
                Assert.DoesNotContain(loaded, item => item.AvailableStock is null or <= 0);

                var ordered = sort switch
                {
                    "price_asc" => loaded.OrderBy(item => item.StartingPrice).ThenBy(item => item.ProductId.ToString("D"), StringComparer.Ordinal),
                    "price_desc" => loaded.OrderByDescending(item => item.StartingPrice).ThenBy(item => item.ProductId.ToString("D"), StringComparer.Ordinal),
                    "newest" => loaded.OrderByDescending(item => item.ProductId == fixture.Product
                        ? DateTimeOffset.MaxValue : eligible.Single(product => product.Id == item.ProductId).Published)
                        .ThenBy(item => item.ProductId.ToString("D"), StringComparer.Ordinal),
                    _ => loaded.OrderBy(item => item.ProductId.ToString("D"), StringComparer.Ordinal)
                };
                Assert.Equal(ordered.Select(item => item.ProductId), loaded.Select(item => item.ProductId));

                var beyondLast = await reader.SearchAsync(null, null, vendorSlug, loaded[^1].ProductId, 1, filters, default);
                Assert.Empty(beyondLast.Items);
                Assert.Equal(4L, beyondLast.TotalCount);
                Assert.Null(beyondLast.NextAfter);
            }

            var empty = await reader.SearchAsync("no-matching-paging-fixture-84963", null, vendorSlug, null, 2,
                new PublicCatalogSearchFilters(Currency: "PKR"), default);
            Assert.Empty(empty.Items);
            Assert.Equal(0L, empty.TotalCount);

            var mediaRoot = Path.Combine(Path.GetTempPath(), "sahulat-search-test-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(mediaRoot);
            try
            {
                using var factory = new PostgresMarketplaceIntegrationTests.IntegrationFactory(
                    Environment.GetEnvironmentVariable("SAHULAT_PHASE1_TEST_RUNTIME_CONNECTION")!, mediaRoot);
                using var client = factory.CreateClient();
                var searchPath = $"/api/v1/catalog/products?vendor={vendorSlug}&sort=price_asc&limit=2&minPrice=400&maxPrice=1200";
                var first = await client.GetFromJsonAsync<PublicProductPage>(searchPath);
                Assert.NotNull(first);
                Assert.Equal(3L, first.TotalCount);
                Assert.Equal("price_asc", first.AppliedSort);
                Assert.Equal(2, first.Items.Count);
                Assert.NotNull(first.NextAfter);
                var second = await client.GetFromJsonAsync<PublicProductPage>($"{searchPath}&after={first.NextAfter}");
                Assert.NotNull(second);
                Assert.Equal(3L, second.TotalCount);
                Assert.Single(second.Items);
                Assert.Null(second.NextAfter);
                Assert.Equal(new[] { 500m, 500m, 1000m }, first.Items.Concat(second.Items).Select(item => item.StartingPrice));
                var legacyPath = $"/api/v1/catalog/search?vendor={vendorSlug}&mode=semantic&limit=1";
                var fallbackFirst = await client.GetFromJsonAsync<CatalogSearchPage>(legacyPath);
                Assert.NotNull(fallbackFirst);
                Assert.Equal("keyword-fallback", fallbackFirst.Mode);
                Assert.NotNull(fallbackFirst.NextAfter);
                var fallbackSecond = await client.GetFromJsonAsync<CatalogSearchPage>($"{legacyPath}&after={fallbackFirst.NextAfter}");
                Assert.NotNull(fallbackSecond);
                Assert.Equal("keyword-fallback", fallbackSecond.Mode);
                Assert.NotEqual(Assert.Single(fallbackFirst.Items).ProductId, Assert.Single(fallbackSecond.Items).ProductId);
                var hybridFallback = await client.GetFromJsonAsync<CatalogSearchPage>(
                    $"/api/v1/catalog/search?vendor={vendorSlug}&mode=hybrid&limit=1");
                Assert.NotNull(hybridFallback);
                Assert.Equal("keyword-fallback", hybridFallback.Mode);
                using var invalid = await client.GetAsync($"/api/v1/catalog/products?vendor={vendorSlug}&sort=rating");
                Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
            }
            finally { Directory.Delete(mediaRoot); }
        }
        finally
        {
            await using var cleanup = admin.CreateCommand("""
                DELETE FROM inventory.inventory_balances WHERE listing_id = ANY(@listings);
                DELETE FROM catalog.listings WHERE id = ANY(@listings);
                DELETE FROM catalog.product_variants WHERE product_id = ANY(@products);
                DELETE FROM catalog.products WHERE id = ANY(@products);
                """);
            cleanup.Parameters.AddWithValue("listings", seed.Select(item => item.Listing).Append(foreignCurrencyListing).ToArray());
            cleanup.Parameters.AddWithValue("products", seed.Select(item => item.Id).ToArray());
            await cleanup.ExecuteNonQueryAsync();
        }
    }

    private sealed class Product(decimal price, int stock, int minutesAgo)
    {
        public Guid Id { get; } = Guid.NewGuid();
        public Guid Variant { get; } = Guid.NewGuid();
        public Guid Listing { get; } = Guid.NewGuid();
        public decimal Price { get; } = price;
        public int Stock { get; } = stock;
        public DateTimeOffset Created { get; } = DateTimeOffset.UtcNow.AddDays(-1).AddMinutes(minutesAgo);
        public DateTimeOffset Published { get; } = DateTimeOffset.UtcNow.AddMinutes(-minutesAgo);
    }
}
