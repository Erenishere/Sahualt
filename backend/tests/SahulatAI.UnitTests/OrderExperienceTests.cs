using System.Net;
using System.Net.Http.Json;
using Isopoh.Cryptography.Argon2;
using Npgsql;
using SahulatAI.Application.Features.Marketplace;
using SahulatAI.Infrastructure.Persistence;

namespace SahulatAI.UnitTests;

[Collection("Postgres integration")]
public sealed class OrderExperienceTests
{
    [PostgresIntegrationFact]
    [Trait("Category","PostgresIntegration")]
    public async Task PublicReviewsUseVerifiedOrdersAndKeepFiltersSeparateFromTotals()
    {
        await using var fixture = await PhaseOneCommerceRegressionTests.Fixture.CreateAsync();
        await using var runtime = NpgsqlDataSource.Create(Environment.GetEnvironmentVariable("SAHULAT_PHASE1_TEST_RUNTIME_CONNECTION")!);
        await using var commerce = NpgsqlDataSource.Create(Environment.GetEnvironmentVariable("SAHULAT_PHASE1_TEST_CART_CONNECTION")!);
        await using var catalog = NpgsqlDataSource.Create(Environment.GetEnvironmentVariable("SAHULAT_PHASE2_TEST_CATALOG_CONNECTION") ??
            Environment.GetEnvironmentVariable("SAHULAT_PHASE1_TEST_RUNTIME_CONNECTION")!);
        var writer = new PostgresCommerceStore(new(commerce));
        var reader = new PostgresPublicReviewReader(runtime);
        var storeReader = new PostgresPublicStoreReader(runtime);
        var settings = new PostgresVendorSettingsStore(runtime, new CatalogWriterDataSource(catalog));

        await using var findSlug = runtime.CreateCommand("SELECT slug FROM catalog.vendors WHERE id=@id");
        findSlug.Parameters.AddWithValue("id", fixture.Vendor);
        var slug = Assert.IsType<string>(await findSlug.ExecuteScalarAsync());
        try
        {
            var initial = Assert.IsType<PublicReviewPage>(await reader.GetAsync(fixture.Product, null, null, "newest", null, 1, default));
            Assert.Null(initial.AverageRating);
            Assert.Equal(0, initial.ReviewCount);
            Assert.Null(await writer.FindReviewableOrderAsync(fixture.Buyer, fixture.Product, default));

            foreach (var (rating, body) in new[] { (2, new string('a', 2000)), (5, "") })
            {
                var order = (await writer.PlaceOrderAsync(fixture.Buyer,
                    new(Guid.NewGuid(), [new(fixture.Listing, 1)], null, "cash_on_delivery",
                        new("Fixture buyer", "03001234567", "Isolated address", null, "Lahore", null, null)), default))!;
                foreach (var status in new[] { "confirmed", "processing", "shipped", "completed" })
                    Assert.Equal(CommerceWriteResult.Updated,
                        await writer.TransitionVendorOrderAsync(fixture.Owner, fixture.Vendor, order.OrderId, status, default));
                Assert.Equal(order.OrderId, await writer.FindReviewableOrderAsync(fixture.Buyer, fixture.Product, default));
                Assert.Null(await writer.FindReviewableOrderAsync(fixture.Owner, fixture.Product, default));
                Assert.Equal(CommerceWriteResult.Updated, await writer.SubmitReviewAsync(fixture.Buyer,
                    order.OrderId, Assert.Single(order.Items).OrderItemId, new(rating, body), default));
                Assert.Null(await writer.FindReviewableOrderAsync(fixture.Buyer, fixture.Product, default));
            }

            var first = (await reader.GetAsync(fixture.Product, null, null, "highest", null, 1, default))!;
            Assert.Equal(2, first.ReviewCount);
            Assert.Equal(3.50m, first.AverageRating);
            Assert.Equal("", Assert.Single(first.Items).Body);
            Assert.NotNull(first.NextAfter);
            var next = (await reader.GetAsync(fixture.Product, null, null, "highest", first.NextAfter, 1, default))!;
            Assert.Equal(2000, Assert.Single(next.Items).Body.Length);
            Assert.Null(next.NextAfter);
            var filtered = (await reader.GetAsync(null, slug, 2, "newest", null, 12, default))!;
            Assert.Equal(2, Assert.Single(filtered.Items).Rating);
            Assert.Equal(2, filtered.ReviewCount);
            Assert.Equal(3.50m, (await storeReader.GetAsync(slug, default))!.AverageRating);
            Assert.Null(await reader.GetAsync(Guid.NewGuid(), null, null, "newest", null, 12, default));

            var details = new StorefrontDetails("Lahore", "https://images.example.com/logo.jpg",
                "https://images.example.com/banner.jpg", "Store policies.");
            var update = new UpdateVendorStoreProfile("Verified fixture store", null, true, details);
            Assert.Equal(CommerceWriteResult.NotFound, await settings.UpdateAsync(fixture.Buyer, fixture.Vendor, update, default));
            Assert.Equal(CommerceWriteResult.Updated, await settings.UpdateAsync(fixture.Owner, fixture.Vendor, update, default));
            Assert.Equal(CommerceWriteResult.Updated, await settings.UpdateAsync(fixture.Owner, fixture.Vendor,
                update with { Details = null, DisplayName = "Legacy settings update" }, default));
            Assert.Equal(details, (await settings.GetAsync(fixture.Owner, fixture.Vendor, default))!.Details);
            Assert.Equal(details, (await storeReader.GetAsync(slug, default))!.Details);

            await fixture.ExecuteAsync("UPDATE catalog.products SET status='paused' WHERE id=@product");
            Assert.Null(await reader.GetAsync(fixture.Product, null, null, "newest", null, 12, default));
            Assert.Equal(0, (await reader.GetAsync(null, slug, null, "newest", null, 12, default))!.ReviewCount);
        }
        finally { await CleanupAsync(fixture); }
    }

    [PostgresIntegrationFact]
    [Trait("Category","PostgresIntegration")]
    public async Task HistoryShipmentDeliveredReviewAndCodAreOwnedAtomicAndIdempotent()
    {
        await using var fixture=await PhaseOneCommerceRegressionTests.Fixture.CreateAsync();
        await using var database=NpgsqlDataSource.Create(Environment.GetEnvironmentVariable("SAHULAT_PHASE1_TEST_CART_CONNECTION")!);
        var store=new PostgresCommerceStore(new(database));
        try
        {
            var order=(await store.PlaceOrderAsync(fixture.Buyer,new(Guid.NewGuid(),[new(fixture.Listing,2)],null,"cash_on_delivery",
                new("Fixture buyer","03001234567","Isolated address",null,"Lahore",null,null)),default))!;
            Assert.Equal("placed",Assert.Single(order.Events!).Status);
            Assert.Equal(order.OrderId,Assert.Single(await store.GetCustomerOrdersAsync(fixture.Buyer,null,1,default)).OrderId);
            Assert.Equal(fixture.Order,Assert.Single(await store.GetCustomerOrdersAsync(fixture.Buyer,null,1,default,order.OrderId)).OrderId);
            Assert.Null(await store.GetCustomerOrderAsync(fixture.Owner,order.OrderId,default));
            var item=Assert.Single(order.Items);
            Assert.Equal(CommerceWriteResult.InvalidTransition,await store.SubmitReviewAsync(fixture.Buyer,order.OrderId,item.OrderItemId,new(5,"Verified fixture review"),default));
            Assert.Equal(CommerceWriteResult.InvalidTransition,await store.RecordCodCollectionAsync(fixture.Owner,fixture.Vendor,order.OrderId,new(Guid.NewGuid()),default));
            Assert.Equal(CommerceWriteResult.NotFound,await store.SaveShipmentAsync(fixture.Buyer,fixture.Vendor,order.OrderId,new("Fixture courier","FIXTURE-01"),default));
            foreach(var status in new[]{"confirmed","processing"})
                Assert.Equal(CommerceWriteResult.Updated,await store.TransitionVendorOrderAsync(fixture.Owner,fixture.Vendor,order.OrderId,status,default));
            Assert.Equal(CommerceWriteResult.Updated,await store.SaveShipmentAsync(fixture.Owner,fixture.Vendor,order.OrderId,new("Fixture courier","FIXTURE-01"),default));
            order=(await store.GetCustomerOrderAsync(fixture.Buyer,order.OrderId,default))!;
            Assert.Equal("FIXTURE-01",order.Shipment!.TrackingNumber);
            Assert.Equal(CommerceWriteResult.Conflict,await store.SaveShipmentAsync(fixture.Owner,fixture.Vendor,order.OrderId,new("Fixture courier","STALE"),default));
            Assert.Equal(CommerceWriteResult.Updated,await store.SaveShipmentAsync(fixture.Owner,fixture.Vendor,order.OrderId,new("Fixture courier","FIXTURE-02",order.Shipment.UpdatedAt),default));
            foreach(var status in new[]{"shipped","completed"})
                Assert.Equal(CommerceWriteResult.Updated,await store.TransitionVendorOrderAsync(fixture.Owner,fixture.Vendor,order.OrderId,status,default));
            order=(await store.GetCustomerOrderAsync(fixture.Buyer,order.OrderId,default))!;
            Assert.Equal(new[]{"placed","confirmed","processing","shipped","completed"},order.Events!.Select(entry=>entry.Status));
            Assert.All(order.Events!,entry=>Assert.Equal("live",entry.Source));
            Assert.Equal(order.Events!.OrderBy(entry=>entry.OccurredAt),order.Events!);
            Assert.Equal("cod_due",order.PaymentStatus);Assert.Null(order.CodCollectedAt);
            var collection=new RecordCodCollection(Guid.NewGuid());
            Assert.Equal(CommerceWriteResult.NotFound,await store.RecordCodCollectionAsync(fixture.Buyer,fixture.Vendor,order.OrderId,collection,default));
            await fixture.ExecuteAsync("UPDATE iam.vendor_memberships SET role='viewer' WHERE vendor_id=@vendor AND user_id=@owner");
            Assert.Equal(CommerceWriteResult.NotFound,await store.RecordCodCollectionAsync(fixture.Owner,fixture.Vendor,order.OrderId,collection,default));
            await fixture.ExecuteAsync("UPDATE iam.vendor_memberships SET role='owner' WHERE vendor_id=@vendor AND user_id=@owner");
            Assert.Equal(CommerceWriteResult.Updated,await store.RecordCodCollectionAsync(fixture.Owner,fixture.Vendor,order.OrderId,collection,default));
            Assert.Equal(CommerceWriteResult.Updated,await store.RecordCodCollectionAsync(fixture.Owner,fixture.Vendor,order.OrderId,collection,default));
            Assert.Equal(CommerceWriteResult.InvalidTransition,await store.RecordCodCollectionAsync(fixture.Owner,fixture.Vendor,order.OrderId,new(Guid.NewGuid()),default));
            var review=new SubmitOrderReview(5,"Verified fixture review");
            Assert.Equal(CommerceWriteResult.NotFound,await store.SubmitReviewAsync(fixture.Owner,order.OrderId,item.OrderItemId,review,default));
            Assert.Equal(CommerceWriteResult.Updated,await store.SubmitReviewAsync(fixture.Buyer,order.OrderId,item.OrderItemId,review,default));
            Assert.Equal(CommerceWriteResult.Updated,await store.SubmitReviewAsync(fixture.Buyer,order.OrderId,item.OrderItemId,review,default));
            Assert.Equal(CommerceWriteResult.Conflict,await store.SubmitReviewAsync(fixture.Buyer,order.OrderId,item.OrderItemId,new(4,"Changed review"),default));
            order=(await store.GetCustomerOrderAsync(fixture.Buyer,order.OrderId,default))!;
            Assert.Equal("paid",order.PaymentStatus);Assert.NotNull(order.CodCollectedAt);Assert.Single(order.Reviews!);
            await using var ledger=database.CreateCommand("SELECT count(*),sum(amount) FROM commerce.payment_events WHERE order_id=@order");
            ledger.Parameters.AddWithValue("order",order.OrderId);await using var reader=await ledger.ExecuteReaderAsync();
            await reader.ReadAsync();Assert.Equal(1,reader.GetInt64(0));Assert.Equal(order.Total,reader.GetDecimal(1));
        }
        finally{await CleanupAsync(fixture);}
    }

    [PostgresIntegrationFact]
    [Trait("Category","PostgresIntegration")]
    public async Task RealCookiesExposeOnlyOwnedHistoryAndDeliveredReviewEntry()
    {
        await using var fixture=await PhaseOneCommerceRegressionTests.Fixture.CreateAsync();
        await using var admin=NpgsqlDataSource.Create(Environment.GetEnvironmentVariable("SAHULAT_PHASE1_TEST_ADMIN_CONNECTION")!);
        var password=Guid.NewGuid().ToString("N");
        await using(var update=admin.CreateCommand("UPDATE iam.users SET password_hash=@hash,email_verified_at=now() WHERE id=ANY(@users)"))
        {
            update.Parameters.AddWithValue("hash",Argon2.Hash(password));update.Parameters.AddWithValue("users",new[]{fixture.Owner,fixture.Buyer});await update.ExecuteNonQueryAsync();
        }
        using var factory=new PostgresMarketplaceIntegrationTests.IntegrationFactory(Environment.GetEnvironmentVariable("SAHULAT_PHASE1_TEST_CART_CONNECTION")!,Path.GetTempPath());
        using var buyer=factory.CreateClient();using var owner=factory.CreateClient();
        buyer.DefaultRequestHeaders.Add("Origin","http://localhost:3000");owner.DefaultRequestHeaders.Add("Origin","http://localhost:3000");
        try
        {
            Assert.Equal(HttpStatusCode.Unauthorized,(await buyer.GetAsync("/api/v1/orders")).StatusCode);
            foreach(var (client,user) in new[]{(buyer,fixture.Buyer),(owner,fixture.Owner)})
                Assert.Equal(HttpStatusCode.OK,(await client.PostAsJsonAsync("/api/v1/auth/login",new{email=user+"@phase1.invalid",password})).StatusCode);
            var response=await buyer.PostAsJsonAsync("/api/v1/orders",new PlaceOrder(Guid.NewGuid(),[new(fixture.Listing,1)],null,"cash_on_delivery",new("Fixture buyer","03001234567","Isolated address",null,"Lahore",null,null)));
            Assert.Equal(HttpStatusCode.Created,response.StatusCode);
            var order=(await response.Content.ReadFromJsonAsync<OrderRecord>())!;Assert.Single(order.Events!);
            Assert.Equal(HttpStatusCode.NotFound,(await owner.GetAsync($"/api/v1/orders/{order.OrderId}")).StatusCode);
            var route=$"/api/v1/orders/{order.OrderId}/items/{order.Items[0].OrderItemId}/review";
            Assert.Equal(HttpStatusCode.BadRequest,(await buyer.PostAsJsonAsync(route,new SubmitOrderReview(6,"Invalid rating"))).StatusCode);
            Assert.Equal(HttpStatusCode.Conflict,(await buyer.PostAsJsonAsync(route,new SubmitOrderReview(5,"Not delivered"))).StatusCode);
            foreach(var status in new[]{"confirmed","processing","shipped","completed"})
                Assert.Equal(HttpStatusCode.NoContent,(await owner.PutAsJsonAsync($"/api/v1/vendors/{fixture.Vendor}/commerce/orders/{order.OrderId}/status",new{status})).StatusCode);
            Assert.Equal(HttpStatusCode.NoContent,(await buyer.PostAsJsonAsync(route,new SubmitOrderReview(5,"Delivered review"))).StatusCode);
            var delivered=(await buyer.GetFromJsonAsync<OrderRecord>($"/api/v1/orders/{order.OrderId}"))!;
            Assert.Equal(5,delivered.Events!.Count);Assert.Equal("cod_due",delivered.PaymentStatus);Assert.Single(delivered.Reviews!);
        }
        finally{await CleanupAsync(fixture);}
    }

    private static Task CleanupAsync(PhaseOneCommerceRegressionTests.Fixture fixture)=>fixture.ExecuteAsync("""
        DELETE FROM commerce.payment_events WHERE order_id IN (SELECT id FROM commerce.orders WHERE customer_user_id IN (@owner,@buyer) AND id<>@order);
        DELETE FROM inventory.inventory_reservations WHERE order_item_id IN(SELECT i.id FROM commerce.order_items i JOIN commerce.orders o ON o.id=i.order_id WHERE o.customer_user_id IN (@owner,@buyer) AND o.id<>@order);
        DELETE FROM commerce.order_items WHERE order_id IN(SELECT id FROM commerce.orders WHERE customer_user_id IN (@owner,@buyer) AND id<>@order);
        DELETE FROM commerce.orders WHERE customer_user_id IN (@owner,@buyer) AND id<>@order;
        """);
}
