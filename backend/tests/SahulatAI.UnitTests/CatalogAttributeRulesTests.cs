using System.Security.Cryptography;
using System.Text;
using SahulatAI.Application.Features.Catalog;

namespace SahulatAI.UnitTests;

public sealed class CatalogAttributeRulesTests
{
    [Fact]
    public void ControlledAttributesAcceptAnApprovedOptionOrPreserveAnUnknownRawValue()
    {
        Assert.True(CatalogAttributeRules.HasValidInputShape(
            new CatalogAttributeValueInput("color", OptionKey: "black"), "text", isControlled: true));
        Assert.True(CatalogAttributeRules.HasValidInputShape(
            new CatalogAttributeValueInput("color", RawValue: "deep teal"), "text", isControlled: true));
        Assert.False(CatalogAttributeRules.HasValidInputShape(
            new CatalogAttributeValueInput("color", TextValue: "black"), "text", isControlled: true));
        Assert.False(CatalogAttributeRules.HasValidInputShape(
            new CatalogAttributeValueInput("color", OptionKey: "black", RawValue: "black"),
            "text", isControlled: true));
    }

    [Theory]
    [InlineData("text", "cotton", true)]
    [InlineData("number", null, true)]
    [InlineData("boolean", null, true)]
    public void TypedAttributeValuesRequireTheMappedDataType(
        string valueType, string? textValue, bool expected)
    {
        var value = valueType switch
        {
            "text" => new CatalogAttributeValueInput("fabric", TextValue: textValue),
            "number" => new CatalogAttributeValueInput("fabric", NumberValue: 5),
            _ => new CatalogAttributeValueInput("fabric", BooleanValue: true)
        };
        Assert.Equal(expected, CatalogAttributeRules.HasValidInputShape(value, valueType));
    }

    [Fact]
    public void CategoryScopeMustMatchTheProductOrVariantOwner()
    {
        Assert.True(CatalogAttributeRules.IsScopeAllowed("product", "product"));
        Assert.True(CatalogAttributeRules.IsScopeAllowed("either", "variant"));
        Assert.False(CatalogAttributeRules.IsScopeAllowed("variant", "product"));
        Assert.False(CatalogAttributeRules.IsScopeAllowed("product", "variant"));
    }

    [Theory]
    [InlineData(5.1234, true)]
    [InlineData(5.12345, false)]
    [InlineData(100000000000000, false)]
    public void NumericAttributeValuesFitTheStoredPrecisionAndScale(decimal value, bool expected)
    {
        Assert.Equal(expected, CatalogAttributeRules.HasValidInputShape(
            new CatalogAttributeValueInput("warranty_years", NumberValue: value), "number"));
    }

    [Fact]
    public void FilterKeysAndOptionKeysMustBeCanonical()
    {
        Assert.True(CatalogAttributeRules.IsValidFilter(new CatalogAttributeFilter("color", "black")));
        Assert.True(CatalogAttributeRules.IsValidFilter(new CatalogAttributeFilter("size", "free-size")));
        Assert.False(CatalogAttributeRules.IsValidFilter(new CatalogAttributeFilter("Color", "black")));
        Assert.False(CatalogAttributeRules.IsValidFilter(new CatalogAttributeFilter("_color", "black")));
        Assert.False(CatalogAttributeRules.IsValidFilter(new CatalogAttributeFilter("color", "not a key")));
        Assert.False(CatalogAttributeRules.IsValidFilter(new CatalogAttributeFilter("color", "-black")));
    }

    [Fact]
    public void MigrationsOneThroughFiveRemainByteStableAfterLineEndingNormalization()
    {
        var expected = new Dictionary<string, string>
        {
            ["ml-pipeline/database/migrations/20260910_001_catalog_core_v1.sql"] = "956ac05cbf94f1feae03b14feb7d69210d39b3e9e133e2f897a0928017a1934d",
            ["ml-pipeline/database/migrations/20260926_002_search_lexical_v1.sql"] = "236625fe66b42cceee6fb8013758f67e578fcc5f13202c993c0158be45ac2f33",
            ["ml-pipeline/database/migrations/20260926_003_text_dense_prototype_v1.sql"] = "208af9a5f98a30d5cc52acc4f250085199d9176163c97672c62301c01467b209",
            ["backend/database/migrations/20261011_004_backend_business_baseline_v1.sql"] = "af5b48cff672509423806f8f77dafeaa3615c7ed15154c222b76dced9ded2eb9",
            ["backend/database/migrations/20261011_005_commerce_foundation_v1.sql"] = "d01a6874553f8879b3b1049b78c4670faab4627bb09f4d8b0cc3192c10135142"
        };
        foreach (var (relativePath, expectedHash) in expected)
        {
            var path = Path.Combine(RepositoryRoot(), relativePath.Replace('/', Path.DirectorySeparatorChar));
            var normalized = File.ReadAllText(path, Encoding.UTF8).Replace("\r\n", "\n").Replace("\r", "\n");
            var actualHash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(normalized)))
                .ToLowerInvariant();
            Assert.Equal(expectedHash, actualHash);
        }
    }

    [Fact]
    public void AttributeMigrationIsAnAdditiveTransactionRegisteredAfterMigrationFive()
    {
        var root = RepositoryRoot();
        var migration = File.ReadAllText(Path.Combine(root,
            "backend/database/migrations/20261013_006_catalog_attributes_v1.sql"));
        var runner = File.ReadAllText(Path.Combine(root, "scripts/apply-platform-migrations.ps1"));
        Assert.Contains("20261011_005_commerce_foundation_v1", migration);
        Assert.Contains("CREATE TABLE catalog.attribute_definitions", migration);
        Assert.Contains("CREATE TABLE catalog.category_attributes", migration);
        Assert.Contains("CREATE TABLE catalog.attribute_options", migration);
        Assert.Contains("CREATE TABLE catalog.product_attribute_values", migration);
        Assert.Contains("CREATE TABLE catalog.variant_attribute_values", migration);
        Assert.Contains("product_has_required_attributes", migration);
        Assert.False(System.Text.RegularExpressions.Regex.IsMatch(
            migration, @"\b(DROP\s+TABLE|DROP\s+COLUMN|TRUNCATE)\b",
            System.Text.RegularExpressions.RegexOptions.IgnoreCase));
        Assert.True(runner.IndexOf("20261011_005_commerce_foundation_v1", StringComparison.Ordinal) <
                    runner.IndexOf("20261013_006_catalog_attributes_v1", StringComparison.Ordinal));

        var smoke = File.ReadAllText(Path.Combine(root,
            "backend/database/tests/catalog_attributes_runtime.sql"));
        Assert.EndsWith("ROLLBACK;" + Environment.NewLine, smoke.TrimEnd() + Environment.NewLine);
        Assert.DoesNotContain("COMMIT;", smoke, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void FashionClipCatalogMigrationIsAdditiveAndRegisteredAfterAttributes()
    {
        var root = RepositoryRoot();
        var migration = File.ReadAllText(Path.Combine(root,
            "backend/database/migrations/20261017_007_fashionclip_live_catalog_v1.sql"));
        var runner = File.ReadAllText(Path.Combine(root, "scripts/apply-platform-migrations.ps1"));
        Assert.Contains("20261013_006_catalog_attributes_v1", migration);
        Assert.Contains("vector(512)", migration);
        Assert.Contains("USING hnsw (embedding public.vector_cosine_ops)", migration);
        Assert.Contains("AFTER INSERT OR UPDATE OF storage_key, sha256, status, archived_at", migration);
        Assert.Contains("ON DELETE CASCADE", migration);
        Assert.True(runner.IndexOf("20261013_006_catalog_attributes_v1", StringComparison.Ordinal) <
                    runner.IndexOf("20261017_007_fashionclip_live_catalog_v1", StringComparison.Ordinal));
        Assert.False(System.Text.RegularExpressions.Regex.IsMatch(
            migration, @"\b(DROP\s+TABLE|DROP\s+COLUMN|TRUNCATE)\b",
            System.Text.RegularExpressions.RegexOptions.IgnoreCase));

        var smoke = File.ReadAllText(Path.Combine(root,
            "backend/database/tests/fashionclip_catalog_runtime.sql"));
        Assert.EndsWith("ROLLBACK;" + Environment.NewLine, smoke.TrimEnd() + Environment.NewLine);
        Assert.DoesNotContain("COMMIT;", smoke, StringComparison.OrdinalIgnoreCase);
    }

    private static string RepositoryRoot()
    {
        var configuredRoot = Environment.GetEnvironmentVariable("SAHULAT_AI_REPOSITORY_ROOT");
        if (!string.IsNullOrWhiteSpace(configuredRoot))
        {
            var fullPath = Path.GetFullPath(configuredRoot);
            if (File.Exists(Path.Combine(fullPath, "scripts/apply-platform-migrations.ps1")))
                return fullPath;
        }

        foreach (var start in new[] { AppContext.BaseDirectory, Directory.GetCurrentDirectory() })
        {
            var current = new DirectoryInfo(start);
            while (current is not null)
            {
                if (File.Exists(Path.Combine(current.FullName, "scripts/apply-platform-migrations.ps1")))
                    return current.FullName;
                current = current.Parent;
            }
        }
        throw new DirectoryNotFoundException("Sahulat AI repository root was not found.");
    }
}
