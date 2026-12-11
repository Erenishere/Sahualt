using Npgsql;
using System.Net;
using System.Net.Http.Json;
using Isopoh.Cryptography.Argon2;
using SahulatAI.Application.Features.Marketplace;
using SahulatAI.Infrastructure.Persistence;

namespace SahulatAI.UnitTests;

[Collection("Postgres integration")]
public sealed class PersistedCartTests
{
    [PostgresIntegrationFact]
    [Trait("Category", "PostgresIntegration")]
    public async Task RealLoginCookieCanUseCartAndRevokedCustomerRoleIsRejectedImmediately()
    {
        await using var fixture = await PhaseOneCommerceRegressionTests.Fixture.CreateAsync();
        var password = Guid.NewGuid().ToString("N");
        await using var admin = NpgsqlDataSource.Create(Environment.GetEnvironmentVariable("SAHULAT_PHASE1_TEST_ADMIN_CONNECTION")!);
        await using (var update = admin.CreateCommand("UPDATE iam.users SET password_hash=@hash, email_verified_at=now() WHERE id=@user"))
        {
            update.Parameters.AddWithValue("hash", Argon2.Hash(password)); update.Parameters.AddWithValue("user", fixture.Buyer);
            await update.ExecuteNonQueryAsync();
        }
        using var factory = new PostgresMarketplaceIntegrationTests.IntegrationFactory(
            Environment.GetEnvironmentVariable("SAHULAT_PHASE1_TEST_CART_CONNECTION")!, Path.GetTempPath());
        using var client = factory.CreateClient();
        client.DefaultRequestHeaders.Add("Origin", "http://localhost:3000");
        try
        {
            Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/v1/cart")).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await client.PostAsJsonAsync("/api/v1/cart/preview", new { items = Array.Empty<CartItemInput>() })).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await client.PostAsJsonAsync("/api/v1/auth/login", new { email = fixture.Buyer + "@phase1.invalid", password })).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/v1/cart")).StatusCode);
            Assert.Equal(HttpStatusCode.NoContent, (await client.PutAsJsonAsync($"/api/v1/cart/items/{fixture.Listing}", new ChangeCartItem(0, new(fixture.Listing, 2)))).StatusCode);
            Assert.Equal(2, (await client.GetFromJsonAsync<CustomerCart>("/api/v1/cart"))!.Groups[0].Lines[0].Quantity);
            // The commerce login needs only the owner-ID column to enforce the existing self-offer guard.
            Assert.Equal(HttpStatusCode.Created, (await client.PostAsJsonAsync("/api/v1/offers", new CreateOffer(fixture.Listing, 800, null))).StatusCode);
            await fixture.ExecuteAsync("UPDATE iam.user_roles SET status='revoked' WHERE user_id=@buyer AND role='customer'");
            Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync("/api/v1/cart")).StatusCode);
        }
        finally { await CleanupAsync(fixture); }
    }

    [PostgresIntegrationFact]
    [Trait("Category", "PostgresIntegration")]
    public async Task MergePersistenceIsolationBlockedItemsAndSavedItemsUseRealPostgres()
    {
        await using var fixture = await PhaseOneCommerceRegressionTests.Fixture.CreateAsync();
        await using var cartDatabase = NpgsqlDataSource.Create(Environment.GetEnvironmentVariable("SAHULAT_PHASE1_TEST_CART_CONNECTION")!);
        var store = new PostgresCartStore(new(cartDatabase), new PostgresPublicCatalogReader(cartDatabase, null));
        var commerce = new PostgresCommerceStore(new(cartDatabase));
        try
        {
            Assert.Equal(CartWriteStatus.Updated, (await store.MergeAsync(fixture.Buyer, new([new(fixture.Listing, 2)]), default)).Status);
            var cart = await store.GetAsync(fixture.Buyer, default);
            Assert.Equal(2, Assert.Single(Assert.Single(cart!.Groups).Lines).Quantity);
            var revision = cart.Revision;
            Assert.Equal(CartWriteStatus.Updated, (await store.MergeAsync(fixture.Buyer, new([new(fixture.Listing, 2)]), default)).Status);
            Assert.Equal(revision, (await store.GetAsync(fixture.Buyer, default))!.Revision);
            Assert.Empty((await store.GetAsync(fixture.Owner, default))!.Groups);
            Assert.Equal(CartWriteStatus.Conflict, (await store.SetItemAsync(fixture.Buyer, new(revision - 1, new(fixture.Listing, 3)), default)).Status);
            Assert.Equal(CartWriteStatus.Updated, (await store.SetItemAsync(fixture.Buyer, new(revision, new(fixture.Listing, 3)), default)).Status);
            await fixture.ExecuteAsync("UPDATE catalog.products SET status = 'paused' WHERE id = @product");
            cart = await store.GetAsync(fixture.Buyer, default);
            var blocked = Assert.Single(Assert.Single(cart!.Groups).Lines);
            Assert.NotNull(blocked.BlockedReason); Assert.Equal("Regression product", blocked.ProductName);
            Assert.Null(Assert.Single(cart.Groups).Pricing);
            Assert.Equal(CartWriteStatus.Updated, (await store.SaveForLaterAsync(fixture.Buyer, fixture.Listing, cart.Revision, default)).Status);
            cart = await store.GetAsync(fixture.Buyer, default);
            Assert.Empty(cart!.Groups); Assert.False(Assert.Single(cart.SavedItems).Available);
        }
        finally { await CleanupAsync(fixture); }
    }

    [PostgresIntegrationFact]
    [Trait("Category", "PostgresIntegration")]
    public async Task PromoShippingAndRetryUseServerTotalsAndSingleOrder()
    {
        await using var fixture = await PhaseOneCommerceRegressionTests.Fixture.CreateAsync();
        await using var cartDatabase = NpgsqlDataSource.Create(Environment.GetEnvironmentVariable("SAHULAT_PHASE1_TEST_CART_CONNECTION")!);
        var store = new PostgresCartStore(new(cartDatabase), new PostgresPublicCatalogReader(cartDatabase, null));
        var commerce = new PostgresCommerceStore(new(cartDatabase));
        await using var admin = NpgsqlDataSource.Create(Environment.GetEnvironmentVariable("SAHULAT_PHASE1_TEST_ADMIN_CONNECTION")!);
        var code = "FIXTURE_" + Guid.NewGuid().ToString("N")[..12].ToUpperInvariant();
        try
        {
            await using (var setup = admin.CreateCommand("""
                INSERT INTO commerce.vendor_delivery_policies(vendor_id,delivery_fee,free_delivery_threshold) VALUES(@vendor,150,2500);
                INSERT INTO commerce.promotion_codes(code,vendor_id,discount_kind,discount_value,starts_at,ends_at)
                VALUES(@code,@vendor,'percent',10,now()-interval '1 hour',now()+interval '1 hour');
                """))
            {
                setup.Parameters.AddWithValue("vendor", fixture.Vendor); setup.Parameters.AddWithValue("code", code);
                await setup.ExecuteNonQueryAsync();
            }
            await store.MergeAsync(fixture.Buyer, new([new(fixture.Listing, 2)]), default);
            var cart = (await store.GetAsync(fixture.Buyer, default))!;
            Assert.Equal(CartWriteStatus.Updated, (await store.SetPromotionAsync(fixture.Buyer, fixture.Vendor, new(cart.Revision, code), default)).Status);
            cart = (await store.GetAsync(fixture.Buyer, default))!;
            var pricing = Assert.Single(cart.Groups).Pricing!;
            Assert.Equal(2000, pricing.Subtotal); Assert.Equal(200, pricing.DiscountTotal); Assert.Equal(150, pricing.DeliveryTotal); Assert.Equal(1950, pricing.Total);
            var delivery = new DeliveryDetails("Fixture buyer", "03001234567", "Isolated test address", null, "Lahore", null, null);
            var request = new CartCheckout(fixture.Vendor, Guid.NewGuid(), pricing.Fingerprint, delivery);
            var orderInput = (await store.PrepareCheckoutAsync(fixture.Buyer, request, default))!;
            var first = (await commerce.PlaceOrderAsync(fixture.Buyer, orderInput, default))!;
            Assert.Equal(pricing.Total, first.Total); Assert.Equal(pricing.DiscountTotal, first.DiscountTotal); Assert.Equal(pricing.DeliveryTotal, first.DeliveryTotal);
            Assert.Equal(first.DiscountTotal, first.Items.Sum(item => item.DiscountTotal));
            await store.CompleteCheckoutAsync(fixture.Buyer, request.IdempotencyKey, first.OrderId, default);
            var retryInput = (await store.PrepareCheckoutAsync(fixture.Buyer, request, default))!;
            var second = (await commerce.PlaceOrderAsync(fixture.Buyer, retryInput, default))!;
            await store.CompleteCheckoutAsync(fixture.Buyer, request.IdempotencyKey, second.OrderId, default);
            Assert.Equal(first.OrderId, second.OrderId); Assert.Empty((await store.GetAsync(fixture.Buyer, default))!.Groups);
            await using var cleanOrder = admin.CreateCommand("""
                DELETE FROM inventory.inventory_reservations WHERE order_item_id IN (SELECT id FROM commerce.order_items WHERE order_id=@order);
                DELETE FROM commerce.cart_checkout_attempts WHERE user_id=@user;
                DELETE FROM commerce.order_items WHERE order_id=@order;
                DELETE FROM commerce.orders WHERE id=@order;
                """);
            cleanOrder.Parameters.AddWithValue("order", first.OrderId); cleanOrder.Parameters.AddWithValue("user", fixture.Buyer);
            await cleanOrder.ExecuteNonQueryAsync();
        }
        finally
        {
            await using var pricingCleanup = admin.CreateCommand("DELETE FROM commerce.promotion_codes WHERE code=@code; DELETE FROM commerce.vendor_delivery_policies WHERE vendor_id=@vendor");
            pricingCleanup.Parameters.AddWithValue("code", code); pricingCleanup.Parameters.AddWithValue("vendor", fixture.Vendor);
            await pricingCleanup.ExecuteNonQueryAsync(); await CleanupAsync(fixture);
        }
    }

    [PostgresIntegrationFact]
    [Trait("Category", "PostgresIntegration")]
    public async Task TwoVendorsKeepIndependentOutcomesAndChangedQuotesCreateNoOrder()
    {
        await using var first = await PhaseOneCommerceRegressionTests.Fixture.CreateAsync();
        await using var second = await PhaseOneCommerceRegressionTests.Fixture.CreateAsync();
        await using var cartDatabase = NpgsqlDataSource.Create(Environment.GetEnvironmentVariable("SAHULAT_PHASE1_TEST_CART_CONNECTION")!);
        var store = new PostgresCartStore(new(cartDatabase), new PostgresPublicCatalogReader(cartDatabase, null));
        var commerce = new PostgresCommerceStore(new(cartDatabase));
        try
        {
            await store.MergeAsync(first.Buyer, new([new(first.Listing, 2), new(second.Listing, 1)]), default);
            var cart = (await store.GetAsync(first.Buyer, default))!;
            Assert.Equal(2, cart.Groups.Count);
            await second.ExecuteAsync("UPDATE inventory.inventory_balances SET on_hand_quantity=0 WHERE listing_id=@listing");
            var delivery = new DeliveryDetails("Fixture buyer", "03001234567", "Isolated address", null, "Lahore", null, null);
            var firstRequest = new CartCheckout(first.Vendor, Guid.NewGuid(), cart.Groups.Single(g => g.VendorId == first.Vendor).Pricing!.Fingerprint, delivery);
            var input = (await store.PrepareCheckoutAsync(first.Buyer, firstRequest, default))!;
            var order = (await commerce.PlaceOrderAsync(first.Buyer, input, default))!;
            await store.CompleteCheckoutAsync(first.Buyer, firstRequest.IdempotencyKey, order.OrderId, default);
            cart = (await store.GetAsync(first.Buyer, default))!;
            Assert.Equal(second.Vendor, Assert.Single(cart.Groups).VendorId);
            Assert.NotNull(Assert.Single(cart.Groups[0].Lines).BlockedReason);
            var secondRequest = new CartCheckout(second.Vendor, Guid.NewGuid(), new string('a', 64), delivery);
            await Assert.ThrowsAsync<QuoteChangedException>(() => store.PrepareCheckoutAsync(first.Buyer, secondRequest, default));
            await second.ExecuteAsync("UPDATE inventory.inventory_balances SET on_hand_quantity=10 WHERE listing_id=@listing");
            cart = (await store.GetAsync(first.Buyer, default))!;
            secondRequest = secondRequest with { ExpectedQuote = Assert.Single(cart.Groups).Pricing!.Fingerprint };
            var stale = (await store.PrepareCheckoutAsync(first.Buyer, secondRequest, default))!;
            await second.ExecuteAsync("UPDATE catalog.listings SET price=1100 WHERE id=@listing");
            await Assert.ThrowsAsync<QuoteChangedException>(() => commerce.PlaceOrderAsync(first.Buyer, stale, default));
            Assert.Single(await commerce.GetCustomerOrdersAsync(first.Buyer, null, 50, default), row => row.OrderId != first.Order);
            cart = (await store.GetAsync(first.Buyer, default))!;
            secondRequest = secondRequest with { IdempotencyKey = Guid.NewGuid(), ExpectedQuote = Assert.Single(cart.Groups).Pricing!.Fingerprint };
            var fresh = (await store.PrepareCheckoutAsync(first.Buyer, secondRequest, default))!;
            var secondOrder = (await commerce.PlaceOrderAsync(first.Buyer, fresh, default))!;
            await store.CompleteCheckoutAsync(first.Buyer, secondRequest.IdempotencyKey, secondOrder.OrderId, default);
            var retry = (await store.PrepareCheckoutAsync(first.Buyer, firstRequest, default))!;
            Assert.Equal(order.OrderId, (await commerce.PlaceOrderAsync(first.Buyer, retry, default))!.OrderId);
            Assert.Empty((await store.GetAsync(first.Buyer, default))!.Groups);
            Assert.Equal(2, (await commerce.GetCustomerOrdersAsync(first.Buyer, null, 50, default)).Count(row => row.OrderId != first.Order));
        }
        finally { await CleanupAsync(first); await CleanupAsync(second); }
    }

    [PostgresIntegrationFact]
    [Trait("Category", "PostgresIntegration")]
    public async Task ConcurrentCheckoutReservesTheLastUnitForOnlyOneBuyer()
    {
        await using var first = await PhaseOneCommerceRegressionTests.Fixture.CreateAsync();
        await using var second = await PhaseOneCommerceRegressionTests.Fixture.CreateAsync();
        await using var database = NpgsqlDataSource.Create(Environment.GetEnvironmentVariable("SAHULAT_PHASE1_TEST_CART_CONNECTION")!);
        var store = new PostgresCartStore(new(database), new PostgresPublicCatalogReader(database, null));
        var commerce = new PostgresCommerceStore(new(database));
        var delivery = new DeliveryDetails("Fixture buyer", "03001234567", "Isolated address", null, "Lahore", null, null);
        try
        {
            await first.ExecuteAsync("UPDATE inventory.inventory_balances SET on_hand_quantity = 1 WHERE listing_id = @listing");

            async Task<PlaceOrder> PrepareAsync(Guid buyer, Guid key)
            {
                Assert.Equal(CartWriteStatus.Updated, (await store.MergeAsync(buyer, new([new(first.Listing, 1)]), default)).Status);
                var cart = (await store.GetAsync(buyer, default))!;
                var pricing = Assert.Single(cart.Groups).Pricing!;
                return (await store.PrepareCheckoutAsync(buyer, new(first.Vendor, key, pricing.Fingerprint, delivery), default))!;
            }

            var attempts = new[]
            {
                (Buyer: first.Buyer, Order: await PrepareAsync(first.Buyer, Guid.NewGuid())),
                (Buyer: second.Buyer, Order: await PrepareAsync(second.Buyer, Guid.NewGuid())),
            };
            var outcomes = await Task.WhenAll(attempts.Select(item => commerce.PlaceOrderAsync(item.Buyer, item.Order, default)));
            var winner = Assert.Single(outcomes.OfType<OrderRecord>());
            var accepted = Assert.Single(attempts, item => item.Buyer == winner.CustomerUserId);
            var rejected = Assert.Single(attempts, item => item.Buyer != winner.CustomerUserId);

            await store.CompleteCheckoutAsync(accepted.Buyer, accepted.Order.IdempotencyKey, winner.OrderId, default);
            Assert.Equal(winner.OrderId, (await commerce.PlaceOrderAsync(accepted.Buyer, accepted.Order, default))!.OrderId);
            Assert.Empty((await store.GetAsync(accepted.Buyer, default))!.Groups);
            var blockedGroup = Assert.Single((await store.GetAsync(rejected.Buyer, default))!.Groups);
            Assert.NotNull(Assert.Single(blockedGroup.Lines).BlockedReason);
            Assert.DoesNotContain(await commerce.GetCustomerOrdersAsync(rejected.Buyer, null, 50, default),
                order => order.Items.Any(item => item.ListingId == first.Listing));
        }
        finally { await CleanupAsync(first); await CleanupAsync(second); }
    }

    [PostgresIntegrationFact]
    [Trait("Category", "PostgresIntegration")]
    public async Task CompletionPreservesNewLineInstancesAndRetriesCannotConsumeThem()
    {
        await using var fixture = await PhaseOneCommerceRegressionTests.Fixture.CreateAsync();
        await using var cartDatabase = NpgsqlDataSource.Create(Environment.GetEnvironmentVariable("SAHULAT_PHASE1_TEST_CART_CONNECTION")!);
        var store = new PostgresCartStore(new(cartDatabase), new PostgresPublicCatalogReader(cartDatabase, null));
        var commerce = new PostgresCommerceStore(new(cartDatabase));
        try
        {
            await store.MergeAsync(fixture.Buyer, new([new(fixture.Listing, 2)]), default);
            var cart = (await store.GetAsync(fixture.Buyer, default))!;
            var request = new CartCheckout(fixture.Vendor, Guid.NewGuid(), cart.Groups[0].Pricing!.Fingerprint,
                new("Fixture buyer", "03001234567", "Isolated address", null, "Lahore", null, null));
            var input = (await store.PrepareCheckoutAsync(fixture.Buyer, request, default))!;
            // A successful request for another owner cannot remove this buyer's line.
            await store.RemoveItemAsync(fixture.Owner, fixture.Listing, 0, default);
            Assert.Single((await store.GetAsync(fixture.Buyer, default))!.Groups);
            await store.RemoveItemAsync(fixture.Buyer, fixture.Listing, cart.Revision, default);
            cart = (await store.GetAsync(fixture.Buyer, default))!;
            await store.SetItemAsync(fixture.Buyer, new(cart.Revision, new(fixture.Listing, 3)), default);
            var order = (await commerce.PlaceOrderAsync(fixture.Buyer, input, default))!;
            await store.CompleteCheckoutAsync(fixture.Buyer, request.IdempotencyKey, order.OrderId, default);
            await store.CompleteCheckoutAsync(fixture.Buyer, request.IdempotencyKey, order.OrderId, default);
            cart = (await store.GetAsync(fixture.Buyer, default))!;
            Assert.Equal(3, Assert.Single(Assert.Single(cart.Groups).Lines).Quantity);
            request = request with { IdempotencyKey = Guid.NewGuid(), ExpectedQuote = cart.Groups[0].Pricing!.Fingerprint };
            input = (await store.PrepareCheckoutAsync(fixture.Buyer, request, default))!;
            await store.SetItemAsync(fixture.Buyer, new(cart.Revision, new(fixture.Listing, 5)), default);
            order = (await commerce.PlaceOrderAsync(fixture.Buyer, input, default))!;
            await store.CompleteCheckoutAsync(fixture.Buyer, request.IdempotencyKey, order.OrderId, default);
            Assert.Equal(2, Assert.Single(Assert.Single((await store.GetAsync(fixture.Buyer, default))!.Groups).Lines).Quantity);
        }
        finally { await CleanupAsync(fixture); }
    }

    [PostgresIntegrationFact]
    [Trait("Category", "PostgresIntegration")]
    public async Task PrivatePausedMergeOffersAndPromotionFailuresStayOwnerScoped()
    {
        await using var fixture = await PhaseOneCommerceRegressionTests.Fixture.CreateAsync();
        await using var cartDatabase = NpgsqlDataSource.Create(Environment.GetEnvironmentVariable("SAHULAT_PHASE1_TEST_CART_CONNECTION")!);
        var store = new PostgresCartStore(new(cartDatabase), new PostgresPublicCatalogReader(cartDatabase, null));
        var commerce = new PostgresCommerceStore(new(cartDatabase));
        try
        {
            await fixture.ExecuteAsync("UPDATE catalog.products SET status='paused' WHERE id=@product");
            Assert.Equal(CartWriteStatus.Updated, (await store.MergeAsync(fixture.Buyer, new([new(fixture.Listing, 1)]), default)).Status);
            var cart = (await store.GetAsync(fixture.Buyer, default))!;
            Assert.Equal("Unavailable item", cart.Groups[0].Lines[0].ProductName);
            Assert.Equal(Guid.Empty, cart.Groups[0].Lines[0].ProductId);
            await fixture.ExecuteAsync("UPDATE catalog.products SET status='published' WHERE id=@product");
            await fixture.SeedExpiredOfferAsync();
            Assert.Equal(CartWriteStatus.Conflict, (await store.MergeAsync(fixture.Owner, new([new(fixture.Listing, 1, fixture.Offer)]), default)).Status);
            Assert.Equal(CartWriteStatus.Updated, (await store.MergeAsync(fixture.Buyer, new([new(fixture.Listing, 1, fixture.Offer)]), default)).Status);
            cart = (await store.GetAsync(fixture.Buyer, default))!;
            Assert.Null(cart.Groups[0].Pricing);
            await store.SetItemAsync(fixture.Buyer, new(cart.Revision, new(fixture.Listing, 1, UseListedPrice: true)), default);
            cart = (await store.GetAsync(fixture.Buyer, default))!;
            Assert.NotNull(cart.Groups[0].Pricing);
            Assert.Equal(CartWriteStatus.InvalidPromotion, (await store.SetPromotionAsync(fixture.Buyer, fixture.Vendor, new(cart.Revision, "INVALID_FIXTURE"), default)).Status);
            Assert.Equal(cart.Revision, (await store.GetAsync(fixture.Buyer, default))!.Revision);
            await fixture.ExecuteAsync("UPDATE iam.user_roles SET status='revoked' WHERE user_id=@buyer AND role='customer'");
            Assert.Null(await store.GetAsync(fixture.Buyer, default));
            Assert.Equal(CartWriteStatus.Forbidden, (await store.RemoveItemAsync(fixture.Buyer, fixture.Listing, cart.Revision, default)).Status);
        }
        finally { await CleanupAsync(fixture); }
    }

    private static Task CleanupAsync(PhaseOneCommerceRegressionTests.Fixture fixture) => fixture.ExecuteAsync("""
        DELETE FROM commerce.cart_checkout_attempts WHERE user_id IN (@owner,@buyer);
        DELETE FROM inventory.inventory_reservations WHERE order_item_id IN (
            SELECT i.id FROM commerce.order_items i JOIN commerce.orders o ON o.id=i.order_id
            WHERE o.customer_user_id IN (@owner,@buyer) AND o.id <> @order);
        DELETE FROM commerce.order_items WHERE order_id IN (
            SELECT id FROM commerce.orders WHERE customer_user_id IN (@owner,@buyer) AND id <> @order);
        DELETE FROM commerce.orders WHERE customer_user_id IN (@owner,@buyer) AND id <> @order;
        DELETE FROM commerce.cart_promotions WHERE user_id IN (@owner,@buyer);
        DELETE FROM commerce.saved_products WHERE user_id IN (@owner,@buyer);
        DELETE FROM commerce.cart_items WHERE user_id IN (@owner,@buyer);
        DELETE FROM commerce.customer_carts WHERE user_id IN (@owner,@buyer);
        """);
}
