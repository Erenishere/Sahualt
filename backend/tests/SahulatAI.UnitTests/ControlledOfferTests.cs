using System.Text.Json;
using System.Net;
using System.Net.Http.Json;
using Isopoh.Cryptography.Argon2;
using Npgsql;
using SahulatAI.Application.Features.Marketplace;
using SahulatAI.Infrastructure.Persistence;

namespace SahulatAI.UnitTests;

[Collection("Postgres integration")]
public sealed class ControlledOfferTests
{
    private static NpgsqlDataSource Restricted() => NpgsqlDataSource.Create(Environment.GetEnvironmentVariable("SAHULAT_PHASE1_TEST_CART_CONNECTION")!);

    [PostgresIntegrationFact]
    [Trait("Category", "PostgresIntegration")]
    public async Task ThreeRoundsResetExpiryAndRedeemExactlyOnceWithFullHistory()
    {
        await using var fixture = await PhaseOneCommerceRegressionTests.Fixture.CreateAsync();
        await using var database = Restricted(); var store = new PostgresCommerceStore(new(database));
        try
        {
            var offer = (await store.CreateOfferAsync(fixture.Buyer, new(fixture.Listing, 800, null, Guid.NewGuid()), default))!;
            Assert.Equal(3, offer.MaxRounds); Assert.Equal(1, offer.RoundNo);
            Assert.InRange((offer.ExpiresAt - offer.CreatedAt).TotalHours, 23.999, 24.001);
            Assert.Equal(CommerceWriteResult.NotFound, await store.DecideOfferAsync(fixture.Buyer, fixture.Vendor, offer.OfferId, new("counter", 900), default));
            Assert.Equal(CommerceWriteResult.Updated, await store.DecideOfferAsync(fixture.Owner, fixture.Vendor, offer.OfferId, new("counter", 900, offer.UpdatedAt), default));
            var counter = (await store.GetCustomerOfferAsync(fixture.Buyer, offer.OfferId, default))!;
            Assert.Equal(2, counter.RoundNo); Assert.True(counter.ExpiresAt > offer.ExpiresAt);
            Assert.Equal(CommerceWriteResult.Conflict, await store.CounterOfferAsync(fixture.Buyer, offer.OfferId, new(850, offer.UpdatedAt), default));
            Assert.Equal(CommerceWriteResult.Updated, await store.CounterOfferAsync(fixture.Buyer, offer.OfferId, new(850, counter.UpdatedAt), default));
            var third = (await store.GetCustomerOfferAsync(fixture.Buyer, offer.OfferId, default))!;
            Assert.Equal(3, third.RoundNo); Assert.Equal("pending", third.Status); Assert.Null(third.CounterPrice);
            Assert.Equal(CommerceWriteResult.InvalidTransition, await store.DecideOfferAsync(fixture.Owner, fixture.Vendor, offer.OfferId, new("counter", 950, third.UpdatedAt), default));
            Assert.Equal(CommerceWriteResult.Updated, await store.DecideOfferAsync(fixture.Owner, fixture.Vendor, offer.OfferId, new("accept", null, third.UpdatedAt), default));
            var checkout = new PlaceOrder(Guid.NewGuid(), [new(fixture.Listing, 1)], offer.OfferId, "cash_on_delivery", new("Fixture buyer", "03001234567", "Isolated address", null, "Lahore", null, null));
            var order = (await store.PlaceOrderAsync(fixture.Buyer, checkout, default))!;
            Assert.Equal(850, order.Total); Assert.Equal(order.OrderId, (await store.PlaceOrderAsync(fixture.Buyer, checkout, default))!.OrderId);
            Assert.Null(await store.PlaceOrderAsync(fixture.Buyer, checkout with { IdempotencyKey = Guid.NewGuid() }, default));
            var final = (await store.GetCustomerOfferAsync(fixture.Buyer, offer.OfferId, default))!;
            Assert.Equal("converted", final.Status);
            Assert.Equal(new[] { "created", "countered", "countered", "accepted", "converted" }, final.Events!.Select(e => e.Action));
            Assert.Equal(new[] { "buyer", "vendor", "buyer" }, final.Events!.Take(3).Select(e => e.Actor));
            Assert.Null(await store.GetCustomerOfferAsync(fixture.Owner, offer.OfferId, default));
        }
        finally
        {
            await fixture.ExecuteAsync("""
                DELETE FROM inventory.inventory_reservations WHERE order_item_id IN(SELECT i.id FROM commerce.order_items i JOIN commerce.orders o ON o.id=i.order_id WHERE o.vendor_id=@vendor AND o.id<>@order);
                DELETE FROM commerce.order_items WHERE order_id IN(SELECT id FROM commerce.orders WHERE vendor_id=@vendor AND id<>@order);
                DELETE FROM commerce.orders WHERE vendor_id=@vendor AND id<>@order;
                """);
        }
    }

    [PostgresIntegrationFact]
    [Trait("Category", "PostgresIntegration")]
    public async Task VersionedRulesAreOptInPrivateAndOfferCreationIsIdempotent()
    {
        await using var fixture = await PhaseOneCommerceRegressionTests.Fixture.CreateAsync();
        await using var database = Restricted(); var store = new PostgresCommerceStore(new(database));
        var low = (await store.CreateOfferAsync(fixture.Buyer, new(fixture.Listing, 100, null), default))!;
        Assert.Equal("pending", low.Status); Assert.Null(low.RuleId);
        await store.WithdrawOfferAsync(fixture.Buyer, low.OfferId, default);
        Assert.Null(await store.GetOfferRulesAsync(fixture.Buyer, fixture.Vendor, default));
        Assert.Equal(CommerceWriteResult.NotFound, await store.SaveOfferRulesAsync(fixture.Buyer, fixture.Vendor, new(0, 600, 950), default));
        Assert.Equal(CommerceWriteResult.Updated, await store.SaveOfferRulesAsync(fixture.Owner, fixture.Vendor, new(0, 600, 950), default));
        Assert.Equal(CommerceWriteResult.Conflict, await store.SaveOfferRulesAsync(fixture.Owner, fixture.Vendor, new(0, 700, 950), default));
        var rejected = (await store.CreateOfferAsync(fixture.Buyer, new(fixture.Listing, 500, null), default))!;
        Assert.Equal("rejected", rejected.Status); Assert.Equal(1, rejected.RuleVersion);
        var key = Guid.NewGuid(); var request = new CreateOffer(fixture.Listing, 960, "Fixture offer", key);
        var accepted = (await store.CreateOfferAsync(fixture.Buyer, request, default))!;
        Assert.Equal("accepted", accepted.Status); Assert.Equal(1, accepted.RuleVersion);
        Assert.Equal(new[] { "created", "accepted" }, accepted.Events!.Select(e => e.Action));
        Assert.Equal(accepted.OfferId, (await store.CreateOfferAsync(fixture.Buyer, request, default))!.OfferId);
        Assert.Null(await store.CreateOfferAsync(fixture.Buyer, request with { OfferedPrice = 970 }, default));
        Assert.Equal(CommerceWriteResult.Updated, await store.SaveOfferRulesAsync(fixture.Owner, fixture.Vendor, new(1, 700, 980), default));
        Assert.Equal(1, (await store.GetCustomerOfferAsync(fixture.Buyer, accepted.OfferId, default))!.RuleVersion);
        var json = JsonSerializer.Serialize(accepted);
        Assert.DoesNotContain("FloorPrice", json); Assert.DoesNotContain("AutoAcceptPrice", json);
        Assert.False(await HasPrivilege(database, "commerce.offer_rules", "UPDATE"));
        Assert.False(await HasPrivilege(database, "commerce.offer_events", "DELETE"));
    }

    [PostgresIntegrationFact]
    [Trait("Category", "PostgresIntegration")]
    public async Task ProductUniquenessExpiryPaginationAndDeactivationUseAuthoritativeState()
    {
        await using var fixture = await PhaseOneCommerceRegressionTests.Fixture.CreateAsync();
        await using var database = Restricted(); var store = new PostgresCommerceStore(new(database));
        var alternate = Guid.NewGuid(); var variant = Guid.NewGuid();
        try
        {
            await fixture.ExecuteAsync($"""
                INSERT INTO catalog.product_variants(id,product_id,variant_code,status) VALUES('{variant}',@product,'second','active');
                INSERT INTO catalog.listings(id,variant_id,price,currency,availability,status,allow_customer_offers) VALUES('{alternate}','{variant}',1000,'PKR','in_stock','active',true);
                INSERT INTO inventory.inventory_balances(listing_id,on_hand_quantity) VALUES('{alternate}',5);
                """);
            var offer = (await store.CreateOfferAsync(fixture.Buyer, new(fixture.Listing, 800, null), default))!;
            Assert.Null(await store.CreateOfferAsync(fixture.Buyer, new(alternate, 800, null), default));
            await fixture.ExecuteAsync("UPDATE commerce.offers SET created_at=now()-interval '2 days',expires_at=now()-interval '1 day' WHERE customer_user_id=@buyer AND vendor_id=@vendor");
            Assert.Equal(CommerceWriteResult.InvalidTransition, await store.DecideOfferAsync(fixture.Owner, fixture.Vendor, offer.OfferId, new("accept", null), default));
            Assert.Equal("expired", (await store.GetCustomerOfferAsync(fixture.Buyer, offer.OfferId, default))!.Status);
            var fresh = (await store.CreateOfferAsync(fixture.Buyer, new(alternate, 850, null), default))!;
            Assert.Equal(offer.OfferId, Assert.Single(await store.GetCustomerOffersAsync(fixture.Buyer, null, 1, default, fresh.OfferId)).OfferId);
            await fixture.ExecuteAsync("UPDATE catalog.products SET status='paused' WHERE id=@product");
            var deactivated = (await store.GetCustomerOfferAsync(fixture.Buyer, fresh.OfferId, default))!;
            Assert.Equal("expired", deactivated.Status); Assert.Equal("expired", deactivated.Events!.Last().Action);
            Assert.Null(await store.CreateOfferAsync(fixture.Buyer, new(alternate, 850, null), default));
            await using var admin = NpgsqlDataSource.Create(Environment.GetEnvironmentVariable("SAHULAT_PHASE1_TEST_ADMIN_CONNECTION")!);
            await using var outbox = admin.CreateCommand("SELECT count(*) FROM integration.outbox_events WHERE aggregate_id=@id AND event_type='offer_expired' AND payload->'recipients' @> @buyer::jsonb");
            outbox.Parameters.AddWithValue("id", fresh.OfferId); outbox.Parameters.AddWithValue("buyer", JsonSerializer.Serialize(new[] { fixture.Buyer }));
            Assert.Equal(1L, await outbox.ExecuteScalarAsync());
        }
        finally
        {
            await fixture.ExecuteAsync($"""
                DELETE FROM commerce.offers WHERE vendor_id=@vendor;
                DELETE FROM inventory.inventory_balances WHERE listing_id='{alternate}';
                DELETE FROM catalog.listings WHERE id='{alternate}'; DELETE FROM catalog.product_variants WHERE id='{variant}';
                """);
        }
    }

    [PostgresIntegrationFact]
    [Trait("Category", "PostgresIntegration")]
    public async Task RealCookieCounterRulesAndVersionBoundariesAreValidatedOverHttp()
    {
        await using var fixture = await PhaseOneCommerceRegressionTests.Fixture.CreateAsync();
        await using var admin = NpgsqlDataSource.Create(Environment.GetEnvironmentVariable("SAHULAT_PHASE1_TEST_ADMIN_CONNECTION")!);
        var password = Guid.NewGuid().ToString("N");
        await using (var update = admin.CreateCommand("UPDATE iam.users SET password_hash=@hash,email_verified_at=now() WHERE id=ANY(@ids)"))
        { update.Parameters.AddWithValue("hash", Argon2.Hash(password)); update.Parameters.AddWithValue("ids", new[] { fixture.Owner, fixture.Buyer }); await update.ExecuteNonQueryAsync(); }
        using var factory = new PostgresMarketplaceIntegrationTests.IntegrationFactory(Environment.GetEnvironmentVariable("SAHULAT_PHASE1_TEST_CART_CONNECTION")!, Path.GetTempPath());
        using var buyer = factory.CreateClient(); using var owner = factory.CreateClient();
        foreach (var (client, id) in new[] { (buyer, fixture.Buyer), (owner, fixture.Owner) })
        { client.DefaultRequestHeaders.Add("Origin", "http://localhost:3000"); Assert.Equal(HttpStatusCode.OK, (await client.PostAsJsonAsync("/api/v1/auth/login", new { email = id + "@phase1.invalid", password })).StatusCode); }
        var rules = $"/api/v1/vendors/{fixture.Vendor}/commerce/offer-rules";
        Assert.Equal(HttpStatusCode.NotFound, (await buyer.GetAsync(rules)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PutAsJsonAsync(rules, new SaveOfferRules(0, 900, 800))).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await owner.PutAsJsonAsync(rules, new SaveOfferRules(0, 600, 980))).StatusCode);
        var create = new CreateOffer(fixture.Listing, 800, "HTTP fixture", Guid.NewGuid());
        var response = await buyer.PostAsJsonAsync("/api/v1/offers", create); Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var offer = (await response.Content.ReadFromJsonAsync<OfferRecord>())!;
        Assert.Equal(offer.OfferId, (await (await buyer.PostAsJsonAsync("/api/v1/offers", create)).Content.ReadFromJsonAsync<OfferRecord>())!.OfferId);
        Assert.DoesNotContain("floorPrice", await response.Content.ReadAsStringAsync());
        var vendorPath = $"/api/v1/vendors/{fixture.Vendor}/commerce/offers/{offer.OfferId}/decision";
        Assert.Equal(HttpStatusCode.NoContent, (await owner.PutAsJsonAsync(vendorPath, new VendorOfferDecision("counter", 900, offer.UpdatedAt))).StatusCode);
        var detail = $"/api/v1/offers/{offer.OfferId}"; var counter = (await buyer.GetFromJsonAsync<OfferRecord>(detail))!;
        Assert.Equal(HttpStatusCode.BadRequest, (await buyer.PostAsJsonAsync(detail + "/counter", new BuyerCounterOffer(850, default))).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await buyer.PostAsJsonAsync(detail + "/counter", new BuyerCounterOffer(850, offer.UpdatedAt))).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await buyer.PostAsJsonAsync(detail + "/counter", new BuyerCounterOffer(850, counter.UpdatedAt))).StatusCode);
        var third = (await buyer.GetFromJsonAsync<OfferRecord>(detail))!;
        Assert.Equal(3, third.RoundNo); Assert.Equal(3, third.Events!.Count);
        Assert.Equal(HttpStatusCode.Conflict, (await owner.PutAsJsonAsync(vendorPath, new VendorOfferDecision("counter", 950, third.UpdatedAt))).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await owner.PutAsJsonAsync(vendorPath, new VendorOfferDecision("accept", null, third.UpdatedAt))).StatusCode);
    }

    private static async Task<bool> HasPrivilege(NpgsqlDataSource database, string table, string privilege)
    {
        await using var command = database.CreateCommand("SELECT has_table_privilege(current_user,@table,@privilege)");
        command.Parameters.AddWithValue("table", table); command.Parameters.AddWithValue("privilege", privilege);
        return (bool)(await command.ExecuteScalarAsync())!;
    }
}
