using Npgsql;
using SahulatAI.Infrastructure.Persistence;
using System.Text.Json;

namespace SahulatAI.UnitTests;

[Collection("Postgres integration")]
public sealed class PublicProductDetailsTests
{
    [PostgresIntegrationFact]
    [Trait("Category", "PostgresIntegration")]
    public async Task GalleryAndSpecificationsExposeOnlyPublishedPublicDisplayValues()
    {
        await using var fixture = await PhaseOneCommerceRegressionTests.Fixture.CreateAsync();
        var primary = Guid.NewGuid();
        var second = Guid.NewGuid();
        var third = Guid.NewGuid();
        var archived = Guid.NewGuid();
        var hiddenVariant = Guid.NewGuid();
        await using var admin = NpgsqlDataSource.Create(Environment.GetEnvironmentVariable("SAHULAT_PHASE1_TEST_ADMIN_CONNECTION")!);
        try
        {
            await fixture.ExecuteAsync("""
                UPDATE catalog.products SET category_id = (SELECT id FROM catalog.categories WHERE slug = 'kurta' AND status = 'active')
                WHERE id = @product;
                INSERT INTO catalog.product_attribute_values (product_id, attribute_id, option_id, provenance)
                SELECT @product, ad.id, ao.id, 'vendor_confirmed'
                FROM catalog.attribute_definitions ad JOIN catalog.attribute_options ao ON ao.attribute_id = ad.id
                WHERE ad.attribute_key = 'fabric' AND ao.option_key = 'cotton';
                INSERT INTO catalog.product_attribute_values (product_id, attribute_id, option_id, provenance)
                SELECT @product, ad.id, ao.id, 'ai_suggested'
                FROM catalog.attribute_definitions ad JOIN catalog.attribute_options ao ON ao.attribute_id = ad.id
                WHERE ad.attribute_key = 'fit' AND ao.option_key = 'regular';
                INSERT INTO catalog.product_attribute_values (product_id, attribute_id, raw_value, provenance)
                SELECT @product, id, 'Private proposal must stay private', 'vendor_entered'
                FROM catalog.attribute_definitions WHERE attribute_key = 'embroidery';
                INSERT INTO catalog.variant_attribute_values (variant_id, attribute_id, option_id, provenance)
                SELECT @variant, ad.id, ao.id, 'vendor_confirmed'
                FROM catalog.attribute_definitions ad JOIN catalog.attribute_options ao ON ao.attribute_id = ad.id
                WHERE ad.attribute_key = 'size' AND ao.option_key = 'm';
                """);
            await using (var images = admin.CreateCommand("""
                INSERT INTO catalog.product_images (id, product_id, storage_key, mime_type, width, height, is_primary, sort_order, status, archived_at)
                SELECT id, @product, 'private-fixture/' || id::text, 'image/png', 2, 2, is_primary, sort_order,
                       CASE WHEN id = @archived THEN 'archived' ELSE 'active' END,
                       CASE WHEN id = @archived THEN now() ELSE NULL END
                FROM (VALUES (@primary, true, 50), (@second, false, 20), (@third, false, 10), (@archived, false, 0))
                     rows(id, is_primary, sort_order);
                INSERT INTO catalog.product_variants (id, product_id, variant_code, status)
                VALUES (@hidden_variant, @product, 'private-no-listing', 'active');
                INSERT INTO catalog.variant_attribute_values (variant_id, attribute_id, option_id, provenance)
                SELECT @hidden_variant, ad.id, ao.id, 'vendor_confirmed'
                FROM catalog.attribute_definitions ad JOIN catalog.attribute_options ao ON ao.attribute_id = ad.id
                WHERE ad.attribute_key = 'size' AND ao.option_key = 'l';
                """))
            {
                images.Parameters.AddWithValue("product", fixture.Product);
                images.Parameters.AddWithValue("primary", primary);
                images.Parameters.AddWithValue("second", second);
                images.Parameters.AddWithValue("third", third);
                images.Parameters.AddWithValue("archived", archived);
                images.Parameters.AddWithValue("hidden_variant", hiddenVariant);
                await images.ExecuteNonQueryAsync();
            }
            var reader = new PostgresPublicCatalogReader(fixture.RuntimeDataSource, null);
            var details = await reader.GetAsync(fixture.Product, fixture.Listing, default);
            Assert.NotNull(details);
            Assert.Equal(primary, details.PrimaryImageId);
            Assert.Equal(new[] { primary, third, second }, details.Images!.Select(image => image.ImageId));
            var fabric = Assert.Single(details.Specifications!, item => item.Key == "fabric");
            Assert.Equal("Cotton", fabric.Value);
            Assert.Null(fabric.VariantId);
            var size = Assert.Single(details.Specifications!, item => item.Key == "size");
            Assert.Equal("M", size.Value);
            Assert.Equal(fixture.Variant, size.VariantId);
            Assert.DoesNotContain(details.Specifications!, item => item.VariantId == hiddenVariant);
            Assert.DoesNotContain(details.Specifications!, item => item.Key is "fit" or "embroidery");
            var json = JsonSerializer.Serialize(details);
            foreach (var privateField in new[] { "Private proposal", "StorageKey", "RawValue", "Provenance", "VerifiedByUserId" })
                Assert.DoesNotContain(privateField, json);

            await fixture.ExecuteAsync("UPDATE catalog.products SET status = 'draft' WHERE id = @product");
            Assert.Null(await reader.GetAsync(fixture.Product, null, default));
            await fixture.ExecuteAsync("UPDATE catalog.products SET status = 'published' WHERE id = @product; UPDATE catalog.vendors SET status = 'suspended' WHERE id = @vendor");
            Assert.Null(await reader.GetAsync(fixture.Product, null, default));
        }
        finally
        {
            await fixture.ExecuteAsync("""
                DELETE FROM catalog.product_images WHERE product_id = @product;
                DELETE FROM catalog.product_attribute_values WHERE product_id = @product;
                DELETE FROM catalog.variant_attribute_values WHERE variant_id IN (SELECT id FROM catalog.product_variants WHERE product_id = @product);
                DELETE FROM catalog.product_variants WHERE product_id = @product AND id <> @variant;
                """);
        }
    }
}
