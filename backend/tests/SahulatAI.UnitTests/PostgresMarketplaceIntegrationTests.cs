using System.Net;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Npgsql;
using SahulatAI.Infrastructure.Persistence;
using SahulatAI.Api;

namespace SahulatAI.UnitTests;

[AttributeUsage(AttributeTargets.Method)]
public sealed class PostgresIntegrationFactAttribute : FactAttribute
{
    public PostgresIntegrationFactAttribute()
    {
        if (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("SAHULAT_PHASE1_TEST_ADMIN_CONNECTION")) ||
            string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("SAHULAT_PHASE1_TEST_RUNTIME_CONNECTION")))
            Skip = "Set private SAHULAT_PHASE1_TEST_ADMIN_CONNECTION and SAHULAT_PHASE1_TEST_RUNTIME_CONNECTION for PostgreSQL integration.";
    }
}

[Collection("Postgres integration")]
public sealed class PostgresMarketplaceIntegrationTests
{
    private const string FrontendOrigin = "http://localhost:3000";

    [PostgresIntegrationFact]
    [Trait("Category", "PostgresIntegration")]
    public async Task Vendor_listing_is_published_and_customer_filters_match_the_exact_variant()
    {
        var adminConnection = Environment.GetEnvironmentVariable("SAHULAT_PHASE1_TEST_ADMIN_CONNECTION");
        var runtimeConnection = Environment.GetEnvironmentVariable("SAHULAT_PHASE1_TEST_RUNTIME_CONNECTION");
        Assert.False(string.IsNullOrWhiteSpace(adminConnection));
        Assert.False(string.IsNullOrWhiteSpace(runtimeConnection));

        var mediaRoot = Path.Combine(Path.GetTempPath(), "sahulat-phase1-api-test-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(mediaRoot);
        try
        {
            await using (var runtime = new NpgsqlConnection(runtimeConnection))
            {
                await runtime.OpenAsync();
                await using var roleCheck = new NpgsqlCommand(
                    "SELECT NOT rolsuper AND rolname <> 'postgres' FROM pg_roles WHERE rolname = current_user", runtime);
                Assert.True((bool?)await roleCheck.ExecuteScalarAsync());
            }

            using var factory = new IntegrationFactory(runtimeConnection, mediaRoot);
            using var client = factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });

            var suffix = Guid.NewGuid().ToString("N");
            var email = $"phase1-{suffix}@example.test";
            var password = Guid.NewGuid().ToString("N") + Guid.NewGuid().ToString("N");

            using (var response = await SendJsonAsync(client, HttpMethod.Post, "/api/v1/auth/vendor-registrations",
                       new { email, password, contactName = "Integration Owner", vendorName = $"Integration Vendor {suffix}" }))
                Assert.Equal(HttpStatusCode.Accepted, response.StatusCode);

            using (var pendingLogin = await SendJsonAsync(client, HttpMethod.Post, "/api/v1/auth/login", new { email, password }))
                Assert.Equal(HttpStatusCode.Unauthorized, pendingLogin.StatusCode);

            Guid userId;
            Guid vendorId;
            string vendorSlug;
            await using (var admin = new NpgsqlConnection(adminConnection))
            {
                await admin.OpenAsync();
                const string activateSql = """
                    WITH target_user AS (
                        UPDATE iam.users SET status = 'active'
                        WHERE email_normalized = @email RETURNING id
                    ), target_vendor AS (
                        UPDATE catalog.vendors v SET status = 'active'
                        FROM target_user u WHERE v.created_by_user_id = u.id
                        RETURNING v.id, v.created_by_user_id, v.slug
                    ), active_membership AS (
                        UPDATE iam.vendor_memberships m SET status = 'active'
                        FROM target_user u, target_vendor v
                        WHERE m.user_id = u.id AND m.vendor_id = v.id
                        RETURNING m.vendor_id
                    )
                    SELECT u.id, v.id, m.vendor_id, v.slug
                    FROM target_user u CROSS JOIN target_vendor v CROSS JOIN active_membership m
                    """;
                await using var activate = new NpgsqlCommand(activateSql, admin);
                activate.Parameters.AddWithValue("email", email);
                await using (var result = await activate.ExecuteReaderAsync())
                {
                    Assert.True(await result.ReadAsync(), "Vendor registration did not create its user, vendor, and membership.");
                    userId = result.GetGuid(0);
                    vendorId = result.GetGuid(1);
                    Assert.Equal(vendorId, result.GetGuid(2));
                    vendorSlug = result.GetString(3);
                }

                await using var otherVendor = new NpgsqlCommand("""
                    INSERT INTO catalog.vendors (display_name, slug, status, created_by_user_id)
                    VALUES ('Other Integration Vendor', @slug, 'active', @user_id)
                    RETURNING id
                    """, admin);
                otherVendor.Parameters.AddWithValue("slug", "other-" + suffix);
                otherVendor.Parameters.AddWithValue("user_id", userId);
                var otherVendorId = (Guid)(await otherVendor.ExecuteScalarAsync())!;

                using (var login = await SendJsonAsync(client, HttpMethod.Post, "/api/v1/auth/login", new { email, password }))
                    Assert.Equal(HttpStatusCode.OK, login.StatusCode);
                using (var me = await client.GetAsync("/api/v1/auth/me"))
                {
                    Assert.Equal(HttpStatusCode.OK, me.StatusCode);
                    var session = await me.Content.ReadFromJsonAsync<SessionResponse>();
                    Assert.Equal(userId, session!.UserId);
                    Assert.Contains(session.Vendors, vendor => vendor.VendorId == vendorId);
                }

                using var categoriesResponse = await client.GetAsync("/api/v1/catalog/categories");
                Assert.Equal(HttpStatusCode.OK, categoriesResponse.StatusCode);
                var categories = await categoriesResponse.Content.ReadFromJsonAsync<List<CategoryResponse>>();
                var kurta = Assert.Single(categories!, category => category.Slug == "kurta");
                using var schemaResponse = await client.GetAsync($"/api/v1/catalog/categories/{kurta.CategoryId}/attributes");
                Assert.Equal(HttpStatusCode.OK, schemaResponse.StatusCode);
                var schema = await schemaResponse.Content.ReadFromJsonAsync<List<AttributeResponse>>();
                foreach (var key in new[] { "color", "size", "fabric", "embroidery", "fit", "occasion" })
                    Assert.Contains(schema!, attribute => attribute.Key == key);
                Assert.Contains(Assert.Single(schema!, attribute => attribute.Key == "color").Options,
                    option => option.Key == "black");
                Assert.Contains(Assert.Single(schema!, attribute => attribute.Key == "size").Options,
                    option => option.Key == "m");

                var draft = await SendJsonAsync(client, HttpMethod.Post,
                    $"/api/v1/vendors/{vendorId}/catalog/products",
                    new { name = $"Black embroidered cotton kurta {suffix}", description = "Disposable integration fixture." });
                using (draft)
                {
                    Assert.Equal(HttpStatusCode.Created, draft.StatusCode);
                    var created = await draft.Content.ReadFromJsonAsync<DraftResponse>();
                    var productId = created!.ProductId;

                    using (var category = await SendJsonAsync(client, HttpMethod.Put,
                               $"/api/v1/vendors/{vendorId}/catalog/products/{productId}/category",
                               new { categoryId = kurta.CategoryId }))
                        Assert.Equal(HttpStatusCode.NoContent, category.StatusCode);

                    using (var prematurePublish = await SendJsonAsync(client, HttpMethod.Post,
                               $"/api/v1/vendors/{vendorId}/catalog/products/{productId}/publish"))
                        Assert.Equal(HttpStatusCode.Conflict, prematurePublish.StatusCode);

                    using (var image = await UploadImageAsync(client, vendorId, productId))
                        Assert.Equal(HttpStatusCode.Created, image.StatusCode);

                    var variants = new List<VariantResponse>();
                    foreach (var input in new[]
                    {
                        new VariantInput("black-small", "s", 3999m, "in_stock", 10),
                        new VariantInput("black-medium", "m", 4499m, "in_stock", 6),
                        new VariantInput("black-large-unknown", "l", 4500m, "in_stock", null),
                        new VariantInput("black-xl-zero", "xl", 4500m, "out_of_stock", 0)
                    })
                    {
                        using var variantResponse = await SendJsonAsync(client, HttpMethod.Post,
                            $"/api/v1/vendors/{vendorId}/catalog/products/{productId}/variants",
                            new
                            {
                                variantCode = input.Code,
                                price = input.Price,
                                currency = "PKR",
                                availability = input.Availability,
                                color = "Black",
                                size = input.Size,
                                onHandQuantity = input.Stock
                            });
                        Assert.Equal(HttpStatusCode.Created, variantResponse.StatusCode);
                        variants.Add((await variantResponse.Content.ReadFromJsonAsync<VariantResponse>())!);
                    }

                    var productValues = new[]
                    {
                        new AttributeValueInput("fabric", "cotton"),
                        new AttributeValueInput("embroidery", "thread"),
                        new AttributeValueInput("fit", "regular"),
                        new AttributeValueInput("occasion", "casual")
                    };
                    var variantValues = variants.Select((variant, index) => new VariantValuesInput(
                        variant.VariantId,
                        new[]
                        {
                            new AttributeValueInput("color", "black"),
                            new AttributeValueInput("size", new[] { "s", "m", "l", "xl" }[index])
                        })).ToArray();
                    using (var saveAttributes = await SendJsonAsync(client, HttpMethod.Put,
                               $"/api/v1/vendors/{vendorId}/catalog/products/{productId}/attributes",
                               new { productValues, variantValues }))
                        Assert.Equal(HttpStatusCode.NoContent, saveAttributes.StatusCode);

                    using var publication = await client.GetAsync($"/api/v1/vendors/{vendorId}/catalog/products/{productId}/publication");
                    var readiness = (await publication.Content.ReadFromJsonAsync<PublicationResponse>())!;
                    Assert.False(readiness.HasValidDescription);
                    Assert.True(readiness.HasCompleteListing);

                    await using var publicationDataSource = new CatalogWriterDataSource(NpgsqlDataSource.Create(runtimeConnection!));
                    var publisher = new PostgresProductPublisher(publicationDataSource);
                    Assert.False(await publisher.PublishAsync(userId, vendorId, productId, default));

                    await using var fixDescription = new NpgsqlCommand(
                        "UPDATE catalog.products SET description = @description WHERE id = @product", admin);
                    fixDescription.Parameters.AddWithValue("description", new string('K', 120));
                    fixDescription.Parameters.AddWithValue("product", productId);
                    Assert.Equal(1, await fixDescription.ExecuteNonQueryAsync());

                    await using var defaultStock = new NpgsqlCommand(
                        "UPDATE inventory.inventory_balances SET on_hand_quantity = @stock WHERE listing_id = @listing", admin);
                    defaultStock.Parameters.AddWithValue("listing", variants[0].ListingId);
                    var quantity = defaultStock.Parameters.Add("stock", NpgsqlTypes.NpgsqlDbType.Integer);
                    quantity.Value = DBNull.Value;
                    Assert.Equal(1, await defaultStock.ExecuteNonQueryAsync());
                    Assert.False(await publisher.PublishAsync(userId, vendorId, productId, default));
                    quantity.Value = 10;
                    Assert.Equal(1, await defaultStock.ExecuteNonQueryAsync());

                    using (var publish = await SendJsonAsync(client, HttpMethod.Post,
                               $"/api/v1/vendors/{vendorId}/catalog/products/{productId}/publish"))
                        Assert.Equal(HttpStatusCode.NoContent, publish.StatusCode);

                    var catalogQuery = $"/api/v1/catalog/products?vendor={vendorSlug}&category=kurta&currency=PKR&inStock=true&attribute=color%3Ablack";
                    var matchingQuery = $"{catalogQuery}&maxPrice=5000&attribute=size%3Am";
                    using var searchResponse = await client.GetAsync(matchingQuery);
                    Assert.Equal(HttpStatusCode.OK, searchResponse.StatusCode);
                    var page = await searchResponse.Content.ReadFromJsonAsync<SearchResponse>();
                    var match = Assert.Single(page!.Items);
                    Assert.Equal(productId, match.ProductId);
                    Assert.Equal(variants[1].ListingId, match.MatchedListingId);
                    Assert.Equal(variants[1].VariantId, match.MatchedVariantId);
                    Assert.Equal("M", match.MatchedSize);
                    Assert.Equal(4499m, match.StartingPrice);
                    Assert.Equal(6, match.AvailableStock);

                    using var detailsResponse = await client.GetAsync(
                        $"/api/v1/catalog/products/{productId}?listingId={variants[1].ListingId}");
                    Assert.Equal(HttpStatusCode.OK, detailsResponse.StatusCode);
                    var details = await detailsResponse.Content.ReadFromJsonAsync<ProductDetailsResponse>();
                    Assert.Equal(variants[1].ListingId, details!.Listings[0].ListingId);

                    await AssertEmptySearch(client,
                        $"{catalogQuery}&maxPrice=4000&attribute=size%3Am");
                    await AssertEmptySearch(client,
                        $"{catalogQuery}&maxPrice=5000&attribute=size%3Al");
                    await AssertEmptySearch(client,
                        $"{catalogQuery}&maxPrice=5000&attribute=size%3Axl");
                    await AssertEmptySearch(client,
                        $"{catalogQuery}&maxPrice=5000&attribute=size%3Axxl");

                    using (var invalidFilter = await client.GetAsync(
                               "/api/v1/catalog/products?category=kurta&attribute=size%3Amade-up"))
                        Assert.Equal(HttpStatusCode.BadRequest, invalidFilter.StatusCode);
                    using (var crossVendor = await client.GetAsync(
                               $"/api/v1/vendors/{otherVendorId}/catalog/products/{productId}"))
                        Assert.Equal(HttpStatusCode.NotFound, crossVendor.StatusCode);
                }
            }
        }
        finally
        {
            if (Directory.Exists(mediaRoot)) Directory.Delete(mediaRoot, recursive: true);
        }
    }

    private static async Task AssertEmptySearch(HttpClient client, string path)
    {
        using var response = await client.GetAsync(path);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var page = await response.Content.ReadFromJsonAsync<SearchResponse>();
        Assert.Empty(page!.Items);
    }

    private static async Task<HttpResponseMessage> SendJsonAsync(
        HttpClient client, HttpMethod method, string path, object? body = null)
    {
        using var request = new HttpRequestMessage(method, path);
        if (body is not null) request.Content = JsonContent.Create(body);
        if (method != HttpMethod.Get) request.Headers.Add("Origin", FrontendOrigin);
        return await client.SendAsync(request);
    }

    private static async Task<HttpResponseMessage> UploadImageAsync(HttpClient client, Guid vendorId, Guid productId)
    {
        using var bitmap = new SkiaSharp.SKBitmap(2, 2);
        bitmap.Erase(SkiaSharp.SKColors.Black);
        using var image = SkiaSharp.SKImage.FromBitmap(bitmap);
        using var encoded = image.Encode(SkiaSharp.SKEncodedImageFormat.Png, 100);
        using var content = new MultipartFormDataContent();
        using var imageContent = new ByteArrayContent(encoded.ToArray());
        imageContent.Headers.ContentType = new System.Net.Http.Headers.MediaTypeHeaderValue("image/png");
        content.Add(imageContent, "image", "kurta.png");
        using var request = new HttpRequestMessage(HttpMethod.Post,
            $"/api/v1/vendors/{vendorId}/catalog/products/{productId}/images") { Content = content };
        request.Headers.Add("Origin", FrontendOrigin);
        return await client.SendAsync(request);
    }

    internal sealed class IntegrationFactory(string runtimeConnection, string mediaRoot)
        : WebApplicationFactory<Program>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment("Development");
            builder.UseSetting("ConnectionStrings:AssistantReader", runtimeConnection);
            builder.UseSetting("ConnectionStrings:IdentityReader", runtimeConnection);
            builder.UseSetting("ConnectionStrings:RegistrationWriter", runtimeConnection);
            builder.UseSetting("ConnectionStrings:CatalogWriter", runtimeConnection);
            builder.UseSetting("ConnectionStrings:CommerceWriter", runtimeConnection);
            builder.UseSetting("ConnectionStrings:AdminWriter", runtimeConnection);
            builder.UseSetting("Frontend:Origin", FrontendOrigin);
            builder.UseSetting("Notifications:WorkerEnabled", "false");
            builder.UseSetting("Media:Provider", "Local");
            builder.UseSetting("Media:Local:Root", mediaRoot);
        }
    }

    private sealed record SessionResponse(Guid UserId, List<VendorResponse> Vendors);
    private sealed record VendorResponse(Guid VendorId);
    private sealed record CategoryResponse(Guid CategoryId, string Name, string Slug);
    private sealed record AttributeResponse(string Key, List<AttributeOptionResponse> Options);
    private sealed record AttributeOptionResponse(string Key, string Label);
    private sealed record DraftResponse(Guid ProductId, string ProductStatus);
    private sealed record VariantResponse(Guid VariantId, Guid ListingId);
    private sealed record AttributeValueInput(string AttributeKey, string? OptionKey = null);
    private sealed record VariantValuesInput(Guid VariantId, IReadOnlyList<AttributeValueInput> Values);
    private sealed record VariantInput(string Code, string Size, decimal Price, string Availability, int? Stock);
    private sealed record PublicationResponse(bool HasValidDescription, bool HasCompleteListing);
    private sealed record SearchResponse(List<SearchItemResponse> Items, Guid? NextAfter);
    private sealed record SearchItemResponse(Guid ProductId, Guid? MatchedListingId, Guid? MatchedVariantId,
        string? MatchedSize, decimal StartingPrice, int? AvailableStock);
    private sealed record ProductDetailsResponse(Guid ProductId, List<ListingResponse> Listings);
    private sealed record ListingResponse(Guid ListingId, Guid VariantId, decimal Price, int? AvailableStock);
}
