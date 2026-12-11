using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Npgsql;
using SahulatAI.Api.Controllers;
using SahulatAI.Application.Features.Marketplace;
using SahulatAI.Infrastructure.Persistence;

namespace SahulatAI.UnitTests;

[Collection("Postgres integration")]
public sealed class PhaseOneCommerceRegressionTests
{
    [PostgresIntegrationFact]
    [Trait("Category", "PostgresIntegration")]
    public async Task VendorReadOfUnacceptedOrderReturnsNoFullContactInPayload()
    {
        await using var fixture = await Fixture.CreateAsync();
        var controller = new VendorCommerceController(fixture.Store, new PostgresVendorAccessReader(fixture.RuntimeDataSource))
        {
            ControllerContext = new ControllerContext
            {
                HttpContext = new DefaultHttpContext
                {
                    User = new ClaimsPrincipal(new ClaimsIdentity(
                        [new Claim(ClaimTypes.NameIdentifier, fixture.Owner.ToString())], "test"))
                }
            }
        };
        var response = Assert.IsType<OkObjectResult>(await controller.GetOrders(fixture.Vendor, null));
        var payload = JsonSerializer.Serialize(response.Value);
        Assert.DoesNotContain(Fixture.Phone, payload);
        Assert.DoesNotContain(Fixture.Address, payload);
        Assert.DoesNotContain("Private apartment", payload);
        Assert.DoesNotContain("54000", payload);
        var order = Assert.Single(Assert.IsAssignableFrom<IReadOnlyList<OrderRecord>>(response.Value));
        Assert.Equal("********", order.Delivery.Phone);
        Assert.Empty(order.Delivery.AddressLine1);
        Assert.Null(order.Delivery.AddressLine2);
        Assert.Null(order.Delivery.PostalCode);

        // A customer's own order retains its contact information.
        var customerOrder = await fixture.Store.GetCustomerOrderAsync(fixture.Buyer, fixture.Order, default);
        Assert.Equal(Fixture.Phone, customerOrder!.Delivery.Phone);

        // Arrange an accepted order and re-read the vendor response (no cached contact).
        await fixture.ExecuteAsync("UPDATE commerce.orders SET status = 'confirmed' WHERE id = @order");
        var accepted = Assert.Single(await fixture.Store.GetVendorOrdersAsync(fixture.Owner, fixture.Vendor, null, 50, default));
        Assert.Equal(Fixture.Phone, accepted.Delivery.Phone);
        Assert.Equal(Fixture.Address, accepted.Delivery.AddressLine1);

        controller.HttpContext.User = new ClaimsPrincipal(new ClaimsIdentity(
            [new Claim(ClaimTypes.NameIdentifier, fixture.Buyer.ToString())], "test"));
        Assert.IsType<NotFoundResult>(await controller.GetOrders(fixture.Vendor, null));
        Assert.IsType<NotFoundResult>(await controller.GetOffers(fixture.Vendor, null));
    }

    [PostgresIntegrationFact]
    [Trait("Category", "PostgresIntegration")]
    public async Task DeniedVendorOfferCallChangesNoRows()
    {
        await using var fixture = await Fixture.CreateAsync();
        await fixture.SeedExpiredOfferAsync();
        var before = await fixture.OfferSnapshotAsync();
        // An unrelated customer cannot trigger maintenance through a vendor read or write.
        Assert.Empty(await fixture.Store.GetVendorOffersAsync(fixture.Buyer, fixture.Vendor, null, 50, default));
        Assert.Equal(before, await fixture.OfferSnapshotAsync());
        Assert.NotEqual(CommerceWriteResult.Updated, await fixture.Store.DecideOfferAsync(
            fixture.Buyer, fixture.Vendor, fixture.Offer, new("accept", null), default));
        Assert.Equal(before, await fixture.OfferSnapshotAsync());

        // A viewer may read, but a denied decision must not expire offers either.
        await fixture.ExecuteAsync("UPDATE iam.vendor_memberships SET role = 'viewer' WHERE vendor_id = @vendor AND user_id = @owner");
        Assert.NotEqual(CommerceWriteResult.Updated, await fixture.Store.DecideOfferAsync(
            fixture.Owner, fixture.Vendor, fixture.Offer, new("reject", null), default));
        Assert.Equal(before, await fixture.OfferSnapshotAsync());
        await fixture.Store.GetVendorOffersAsync(fixture.Owner, fixture.Vendor, null, 50, default);
        Assert.Contains("expired", await fixture.OfferSnapshotAsync());
    }

    [PostgresIntegrationFact]
    [Trait("Category", "PostgresIntegration")]
    public async Task DualRoleAccountCannotOfferOnOwnListing()
    {
        await using var fixture = await Fixture.CreateAsync();
        Assert.Null(await fixture.Store.CreateOfferAsync(fixture.Owner, new(fixture.Listing, 800m, null), default));
        // Positive control: the listing accepts the same offer from an unrelated buyer.
        Assert.NotNull(await fixture.Store.CreateOfferAsync(fixture.Buyer, new(fixture.Listing, 800m, null), default));
    }

    // Uses the existing explicit integration-test connections, never application credentials.
    // Every row belongs to a unique fixture; cleanup removes only those rows and writes no DDL.
    internal sealed class Fixture : IAsyncDisposable
    {
        public const string Phone = "03001234567";
        public const string Address = "123 Private test street";
        public Guid Owner { get; } = Guid.NewGuid();
        public Guid Buyer { get; } = Guid.NewGuid();
        public Guid Vendor { get; } = Guid.NewGuid();
        public Guid Product { get; } = Guid.NewGuid();
        public Guid Variant { get; } = Guid.NewGuid();
        public Guid Listing { get; } = Guid.NewGuid();
        public Guid Order { get; } = Guid.NewGuid();
        public Guid Offer { get; } = Guid.NewGuid();
        private readonly NpgsqlDataSource admin = NpgsqlDataSource.Create(
            Environment.GetEnvironmentVariable("SAHULAT_PHASE1_TEST_ADMIN_CONNECTION")!);
        private readonly CommerceDataSource runtime = new(NpgsqlDataSource.Create(
            Environment.GetEnvironmentVariable("SAHULAT_PHASE1_TEST_RUNTIME_CONNECTION")!));
        public PostgresCommerceStore Store { get; }
        internal NpgsqlDataSource RuntimeDataSource => runtime.DataSource;
        private Fixture() => Store = new(runtime);

        public static async Task<Fixture> CreateAsync()
        {
            var fixture = new Fixture();
            try
            {
                await fixture.ExecuteAsync("""
                    INSERT INTO iam.users (id, email, email_normalized, password_hash, display_name, status)
                    SELECT id, id::text || '@phase1.invalid', id::text || '@phase1.invalid',
                           '$argon2id$' || id::text, 'Isolated regression fixture', 'active'
                    FROM (VALUES (@owner), (@buyer)) ids(id);
                    INSERT INTO iam.user_roles (user_id, role) VALUES (@owner, 'customer'), (@buyer, 'customer');
                    INSERT INTO catalog.vendors (id, display_name, slug, status, created_by_user_id, allow_customer_offers)
                    VALUES (@vendor, 'Isolated regression store', 'regression-' || @vendor::text, 'active', @owner, true);
                    INSERT INTO iam.vendor_memberships (vendor_id, user_id, role, status)
                    VALUES (@vendor, @owner, 'owner', 'active');
                    INSERT INTO catalog.products (id, vendor_id, name, description, status, published_at)
                    VALUES (@product, @vendor, 'Regression product', 'Isolated fixture', 'published', now());
                    INSERT INTO catalog.product_variants (id, product_id, variant_code, status, is_default)
                    VALUES (@variant, @product, 'fixture', 'active', true);
                    INSERT INTO catalog.listings (id, variant_id, price, currency, availability, status, allow_customer_offers)
                    VALUES (@listing, @variant, 1000, 'PKR', 'in_stock', 'active', true);
                    INSERT INTO inventory.inventory_balances (listing_id, on_hand_quantity) VALUES (@listing, 10);
                    INSERT INTO commerce.orders (id, customer_user_id, vendor_id, idempotency_key,
                        idempotency_fingerprint, payment_method, payment_status, currency, subtotal, total,
                        delivery_name, delivery_phone, delivery_address_line1, delivery_address_line2,
                        delivery_city, delivery_province, delivery_postal_code)
                    VALUES (@order, @buyer, @vendor, @order, repeat('a', 64), 'cash_on_delivery', 'cod_due',
                        'PKR', 1000, 1000, 'Test buyer', '03001234567', '123 Private test street',
                        'Private apartment', 'Lahore', 'Punjab', '54000');
                    """);
                return fixture;
            }
            catch
            {
                await fixture.DisposeAsync();
                throw;
            }
        }

        public Task SeedExpiredOfferAsync() => ExecuteAsync("""
            INSERT INTO commerce.offers (id, customer_user_id, vendor_id, listing_id, currency,
                listed_price, offered_price, created_at, expires_at)
            VALUES (@offer, @buyer, @vendor, @listing, 'PKR', 1000, 800,
                now() - interval '2 days', now() - interval '1 day');
            """);

        public async Task<string> OfferSnapshotAsync()
        {
            await using var command = Command("SELECT row_to_json(o)::text FROM commerce.offers o WHERE id = @offer");
            return (string)(await command.ExecuteScalarAsync())!;
        }

        public async Task ExecuteAsync(string sql)
        {
            await using var command = Command(sql);
            await command.ExecuteNonQueryAsync();
        }

        private NpgsqlCommand Command(string sql)
        {
            var command = admin.CreateCommand(sql);
            foreach (var (key, value) in new[] { ("owner", Owner), ("buyer", Buyer), ("vendor", Vendor),
                ("product", Product), ("variant", Variant), ("listing", Listing), ("order", Order), ("offer", Offer) })
                command.Parameters.AddWithValue(key, value);
            return command;
        }

        public async ValueTask DisposeAsync()
        {
            try
            {
                await ExecuteAsync("""
                    DELETE FROM commerce.orders WHERE id = @order;
                    DELETE FROM commerce.offers WHERE vendor_id = @vendor;
                    DELETE FROM inventory.inventory_balances WHERE listing_id = @listing;
                    DELETE FROM catalog.listings WHERE id = @listing;
                    DELETE FROM catalog.product_variants WHERE id = @variant;
                    DELETE FROM catalog.products WHERE id = @product;
                    DELETE FROM iam.vendor_memberships WHERE vendor_id = @vendor;
                    DELETE FROM catalog.vendors WHERE id = @vendor;
                    DELETE FROM iam.user_roles WHERE user_id IN (@owner, @buyer);
                    DELETE FROM iam.users WHERE id IN (@owner, @buyer);
                    """);
            }
            finally
            {
                await runtime.DisposeAsync();
                await admin.DisposeAsync();
            }
        }
    }
}
