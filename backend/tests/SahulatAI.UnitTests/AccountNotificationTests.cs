using System.Net;
using System.Net.Http.Json;
using Isopoh.Cryptography.Argon2;
using Npgsql;
using SahulatAI.Application.Features.Marketplace;
using SahulatAI.Infrastructure.Persistence;

namespace SahulatAI.UnitTests;

[Collection("Postgres integration")]
public sealed class AccountNotificationTests
{
    private static NpgsqlDataSource Restricted()=>NpgsqlDataSource.Create(Environment.GetEnvironmentVariable("SAHULAT_PHASE1_TEST_CART_CONNECTION")!);
    private static NpgsqlDataSource Admin()=>NpgsqlDataSource.Create(Environment.GetEnvironmentVariable("SAHULAT_PHASE1_TEST_ADMIN_CONNECTION")!);
    private static SaveCustomerAddress Address(string label,bool primary)=>new(null,label,"Fixture recipient","03001234567","Isolated address",null,"Lahore","Punjab","54000",primary);
    private static Task Profiles(PhaseOneCommerceRegressionTests.Fixture fixture)=>fixture.ExecuteAsync("INSERT INTO iam.customer_profiles(user_id) VALUES(@owner),(@buyer) ON CONFLICT DO NOTHING;");
    private static Task CleanProfiles(PhaseOneCommerceRegressionTests.Fixture fixture)=>fixture.ExecuteAsync("DELETE FROM iam.customer_addresses WHERE user_id IN (@owner,@buyer);DELETE FROM iam.customer_profiles WHERE user_id IN (@owner,@buyer);");

    [PostgresIntegrationFact,Trait("Category","PostgresIntegration")]
    public async Task AddressDefaultsOwnershipStaleEditsAndArchivePreserveOrderSnapshots()
    {
        await using var fixture=await PhaseOneCommerceRegressionTests.Fixture.CreateAsync();await Profiles(fixture);
        await using var db=Restricted();var accounts=new PostgresAccountStore(new(db));
        try
        {
            var home=(await accounts.SaveAddressAsync(fixture.Buyer,Address("Home",true),default))!;
            Assert.NotNull(home.UpdatedAt);
            Assert.Null(await accounts.SaveAddressAsync(fixture.Owner,Address("Intrusion",true) with{AddressId=home.AddressId},default));
            Assert.True(Assert.Single((await accounts.GetProfileAsync(fixture.Buyer,default))!.Addresses).IsDefault);
            var office=(await accounts.SaveAddressAsync(fixture.Buyer,Address("Office",true),default))!;
            await Assert.ThrowsAsync<AccountConflictException>(()=>accounts.SaveAddressAsync(fixture.Buyer,Address("Stale",false) with{AddressId=home.AddressId,ExpectedUpdatedAt=home.UpdatedAt},default));
            Assert.Equal(CommerceWriteResult.NotFound,await accounts.ArchiveAddressAsync(fixture.Owner,office.AddressId,office.UpdatedAt,default));
            Assert.Equal(CommerceWriteResult.Updated,await accounts.ArchiveAddressAsync(fixture.Buyer,office.AddressId,office.UpdatedAt,default));
            Assert.Equal(CommerceWriteResult.Updated,await accounts.ArchiveAddressAsync(fixture.Buyer,office.AddressId,office.UpdatedAt,default));
            var remaining=Assert.Single((await accounts.GetProfileAsync(fixture.Buyer,default))!.Addresses);Assert.True(remaining.IsDefault);Assert.Equal(home.AddressId,remaining.AddressId);
            Assert.Equal(CommerceWriteResult.Updated,await accounts.UpdateProfileAsync(fixture.Buyer,new("Updated fixture buyer",null),default));
            Assert.Equal("Updated fixture buyer",(await accounts.GetProfileAsync(fixture.Buyer,default))!.DisplayName);
            var order=await fixture.Store.GetCustomerOrderAsync(fixture.Buyer,fixture.Order,default);
            Assert.Equal(PhaseOneCommerceRegressionTests.Fixture.Address,order!.Delivery.AddressLine1);
            Assert.Equal(CommerceWriteResult.Updated,await accounts.FollowStoreAsync(fixture.Buyer,fixture.Vendor,true,default));
            Assert.Equal(CommerceWriteResult.Updated,await accounts.FollowStoreAsync(fixture.Buyer,fixture.Vendor,true,default));
            Assert.Single((await accounts.GetFollowedStoresAsync(fixture.Buyer,default))!);Assert.Empty((await accounts.GetFollowedStoresAsync(fixture.Owner,default))!);
            await fixture.ExecuteAsync("UPDATE catalog.vendors SET status='suspended' WHERE id=@vendor");
            Assert.False(Assert.Single((await accounts.GetFollowedStoresAsync(fixture.Buyer,default))!).Available);
            Assert.Equal(CommerceWriteResult.Updated,await accounts.FollowStoreAsync(fixture.Buyer,fixture.Vendor,false,default));
            Assert.Empty((await accounts.GetFollowedStoresAsync(fixture.Buyer,default))!);
        }
        finally{await CleanProfiles(fixture);}
    }

    [PostgresIntegrationFact,Trait("Category","PostgresIntegration")]
    public async Task EveryEventIsOwnedPreferenceFilteredAndDeduplicatedAcrossWorkers()
    {
        await using var fixture=await PhaseOneCommerceRegressionTests.Fixture.CreateAsync();await fixture.SeedExpiredOfferAsync();
        await using var db=Restricted();await using var admin=Admin();var store=new PostgresNotificationStore(new(db));
        foreach(var invalidBatch in new[]{"NULL","0","101"})
        {
            await using var invalid=db.CreateCommand($"SELECT integration.dispatch_notifications({invalidBatch}::integer)");
            var error=await Assert.ThrowsAsync<PostgresException>(async()=>await invalid.ExecuteScalarAsync());
            Assert.Equal("P0001",error.SqlState);
        }
        var types=new[]{"offer_created","offer_countered","offer_accepted","offer_rejected","offer_expired","order_confirmed","order_shipped","order_delivered","order_cancelled","low_stock"};
        var events=types.Select(_=>Guid.NewGuid()).ToArray();
        for(var i=0;i<types.Length;i++)
        {
            await using var insert=admin.CreateCommand("INSERT INTO integration.outbox_events(id,event_type,aggregate_type,aggregate_id,payload) VALUES(@id,@type,@aggregate,@entity,'{}'::jsonb)");
            insert.Parameters.AddWithValue("id",events[i]);insert.Parameters.AddWithValue("type",types[i]);insert.Parameters.AddWithValue("aggregate",types[i].StartsWith("offer_")?"offer":types[i]=="low_stock"?"listing":"order");
            insert.Parameters.AddWithValue("entity",types[i].StartsWith("offer_")?fixture.Offer:types[i]=="low_stock"?fixture.Listing:fixture.Order);await insert.ExecuteNonQueryAsync();
        }
        Assert.Equal(CommerceWriteResult.Updated,await store.SavePreferencesAsync(fixture.Buyer,[new("offer_rejected","in_app",false)],default));
        await Task.WhenAll(Drain(db),Drain(db));await Drain(db);
        await using(var count=admin.CreateCommand("SELECT count(*),count(DISTINCT(source_event_id,user_id)) FROM integration.notifications WHERE source_event_id=ANY(@events)"))
        {count.Parameters.AddWithValue("events",events);await using var row=await count.ExecuteReaderAsync();Assert.True(await row.ReadAsync());Assert.Equal(18L,row.GetInt64(0));Assert.Equal(row.GetInt64(0),row.GetInt64(1));}
        var page=(await store.GetInboxAsync(fixture.Buyer,1,false,null,default))!;Assert.Single(page.Items);Assert.True(page.UnreadCount>1);Assert.NotNull(page.NextCursor);
        Assert.True(NotificationCursor.TryDecode(page.NextCursor,out var cursor));var older=(await store.GetInboxAsync(fixture.Buyer,1,false,cursor,default))!;
        Assert.NotEqual(page.Items[0].NotificationId,older.Items[0].NotificationId);
        Assert.Equal(CommerceWriteResult.NotFound,await store.MarkReadAsync(fixture.Owner,page.Items[0].NotificationId,true,default));
        Assert.Equal(CommerceWriteResult.Updated,await store.MarkReadAsync(fixture.Buyer,page.Items[0].NotificationId,true,default));
        Assert.Equal(page.UnreadCount-1,(await store.GetInboxAsync(fixture.Buyer,100,true,null,default))!.UnreadCount);
        Assert.Equal(CommerceWriteResult.Updated,await store.MarkReadAsync(fixture.Buyer,page.Items[0].NotificationId,false,default));
        Assert.Equal(page.UnreadCount,(await store.GetInboxAsync(fixture.Buyer,100,true,null,default))!.UnreadCount);
        Assert.False(await Privilege(db,"SELECT has_table_privilege(current_user,'integration.notifications','INSERT')"));
        Assert.False(await Privilege(db,"SELECT has_column_privilege(current_user,'integration.notifications','title','UPDATE')"));
        Assert.False(await Privilege(db,"SELECT has_table_privilege(current_user,'integration.outbox_events','SELECT')"));
    }

    [PostgresIntegrationFact,Trait("Category","PostgresIntegration")]
    public async Task LowStockAlertsCrossThresholdOnceAndExcludeRevokedVendorStaff()
    {
        await using var fixture=await PhaseOneCommerceRegressionTests.Fixture.CreateAsync();await using var db=Restricted();var store=new PostgresNotificationStore(new(db));
        await fixture.ExecuteAsync("UPDATE inventory.inventory_balances SET on_hand_quantity=4 WHERE listing_id=@listing;UPDATE inventory.inventory_balances SET on_hand_quantity=3 WHERE listing_id=@listing;UPDATE inventory.inventory_balances SET on_hand_quantity=10 WHERE listing_id=@listing;UPDATE inventory.inventory_balances SET on_hand_quantity=5 WHERE listing_id=@listing;");
        await Drain(db);var owner=(await store.GetInboxAsync(fixture.Owner,100,false,null,default))!;Assert.Equal(2,owner.Items.Count(n=>n.Type=="low_stock"));
        Assert.DoesNotContain((await store.GetInboxAsync(fixture.Buyer,100,false,null,default))!.Items,n=>n.Type=="low_stock");
        await fixture.ExecuteAsync("UPDATE iam.vendor_memberships SET role='viewer' WHERE vendor_id=@vendor AND user_id=@owner;UPDATE inventory.inventory_balances SET on_hand_quantity=10 WHERE listing_id=@listing;UPDATE inventory.inventory_balances SET on_hand_quantity=4 WHERE listing_id=@listing;");
        await Drain(db);Assert.Equal(2,(await store.GetInboxAsync(fixture.Owner,100,false,null,default))!.Items.Count(n=>n.Type=="low_stock"));
    }

    [PostgresIntegrationFact,Trait("Category","PostgresIntegration")]
    public async Task RealCookieAccountAndNotificationContractsRejectForeignAndInvalidWrites()
    {
        await using var fixture=await PhaseOneCommerceRegressionTests.Fixture.CreateAsync();await Profiles(fixture);await using var admin=Admin();
        var password=Guid.NewGuid().ToString("N");
        await using(var update=admin.CreateCommand("UPDATE iam.users SET password_hash=@hash,email_verified_at=now() WHERE id=ANY(@ids)"))
        {update.Parameters.AddWithValue("hash",Argon2.Hash(password));update.Parameters.AddWithValue("ids",new[]{fixture.Owner,fixture.Buyer});await update.ExecuteNonQueryAsync();}
        using var factory=new PostgresMarketplaceIntegrationTests.IntegrationFactory(Environment.GetEnvironmentVariable("SAHULAT_PHASE1_TEST_CART_CONNECTION")!,Path.GetTempPath());
        using var buyer=factory.CreateClient();using var outsider=factory.CreateClient();
        try
        {
            Assert.Equal(HttpStatusCode.Unauthorized,(await buyer.GetAsync("/api/v1/account/notifications")).StatusCode);
            foreach(var (client,id) in new[]{(buyer,fixture.Buyer),(outsider,fixture.Owner)})
            {client.DefaultRequestHeaders.Add("Origin","http://localhost:3000");Assert.Equal(HttpStatusCode.OK,(await client.PostAsJsonAsync("/api/v1/auth/login",new{email=id+"@phase1.invalid",password})).StatusCode);}
            Assert.Equal(HttpStatusCode.BadRequest,(await buyer.GetAsync("/api/v1/account/notifications?cursor=not-a-cursor")).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest,(await buyer.PutAsJsonAsync("/api/v1/account/notifications/preferences",new SaveNotificationPreferences([new("offer_created","email",true)]))).StatusCode);
            Assert.Equal(HttpStatusCode.NoContent,(await buyer.PutAsJsonAsync("/api/v1/account/notifications/preferences",new SaveNotificationPreferences([new("offer_created","in_app",false)]))).StatusCode);
            Assert.NotNull((await buyer.GetFromJsonAsync<AccountProfile>("/api/v1/account/profile"))!.EmailVerifiedAt);
            var saved=await buyer.PostAsJsonAsync("/api/v1/account/addresses",Address("HTTP home",true));Assert.Equal(HttpStatusCode.Created,saved.StatusCode);var address=(await saved.Content.ReadFromJsonAsync<CustomerAddress>())!;
            Assert.Equal(HttpStatusCode.NotFound,(await outsider.DeleteAsync($"/api/v1/account/addresses/{address.AddressId}")).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest,(await buyer.PutAsJsonAsync("/api/v1/account/profile",new UpdateAccountProfile("Invalid\nname",null))).StatusCode);
            Assert.Equal(HttpStatusCode.NoContent,(await buyer.PutAsJsonAsync($"/api/v1/account/followed-stores/{fixture.Vendor}",new{})).StatusCode);
            Assert.Single((await buyer.GetFromJsonAsync<FollowedStore[]>("/api/v1/account/followed-stores"))!);
            Assert.Empty((await outsider.GetFromJsonAsync<FollowedStore[]>("/api/v1/account/followed-stores"))!);
            Assert.Equal(HttpStatusCode.NoContent,(await buyer.DeleteAsync($"/api/v1/account/addresses/{address.AddressId}?expectedUpdatedAt={Uri.EscapeDataString(address.UpdatedAt!.Value.ToString("O"))}")).StatusCode);
        }
        finally{await CleanProfiles(fixture);}
    }

    [Fact]
    public void NotificationCursorRejectsCorruptionAndRoundTripsImmutableSortKeys()
    {
        var expected=new NotificationCursor(false,DateTimeOffset.UtcNow,Guid.NewGuid());Assert.True(NotificationCursor.TryDecode(expected.Encode(),out var actual));Assert.Equal(expected,actual);
        foreach(var bad in new[]{"",new string('a',257),"%%%","e30"})Assert.False(NotificationCursor.TryDecode(bad,out _));
    }
    private static async Task Drain(NpgsqlDataSource database)
    {
        for(var attempt=0;attempt<20;attempt++){await using var command=database.CreateCommand("SELECT integration.dispatch_notifications(100)");if((int)(await command.ExecuteScalarAsync())!<100)return;}
    }
    private static async Task<bool> Privilege(NpgsqlDataSource db,string sql){await using var command=db.CreateCommand(sql);return (bool)(await command.ExecuteScalarAsync())!;}
}
