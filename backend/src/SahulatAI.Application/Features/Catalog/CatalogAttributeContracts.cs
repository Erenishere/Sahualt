namespace SahulatAI.Application.Features.Catalog;

public sealed record PublicCatalogCategory(Guid CategoryId, Guid? ParentId, string Name, string Slug);

public sealed record CatalogAttributeOption(string Key, string Label);

public sealed record CatalogAttributeDefinition(
    string Key,
    string DisplayName,
    string ValueType,
    bool IsControlled,
    string ValueScope,
    bool RequiredForPublication,
    bool Filterable,
    IReadOnlyList<CatalogAttributeOption> Options);

public sealed record CatalogAttributeValueInput(
    string AttributeKey,
    string? OptionKey = null,
    string? TextValue = null,
    decimal? NumberValue = null,
    bool? BooleanValue = null,
    string? RawValue = null);

public sealed record CatalogAttributeValue(
    string AttributeKey,
    string? OptionKey,
    string? DisplayValue,
    string? TextValue,
    decimal? NumberValue,
    bool? BooleanValue,
    string? RawValue,
    string Provenance);

public sealed record VariantCatalogAttributeValues(
    Guid VariantId,
    IReadOnlyList<CatalogAttributeValue> Values);

public sealed record CatalogProductAttributeState(
    Guid? CategoryId,
    IReadOnlyList<CatalogAttributeDefinition> Definitions,
    IReadOnlyList<CatalogAttributeValue> ProductValues,
    IReadOnlyList<VariantCatalogAttributeValues> VariantValues);

public sealed record SaveCatalogProductAttributes(
    IReadOnlyList<CatalogAttributeValueInput> ProductValues,
    IReadOnlyList<VariantCatalogAttributeValuesInput> VariantValues);

public sealed record VariantCatalogAttributeValuesInput(
    Guid VariantId,
    IReadOnlyList<CatalogAttributeValueInput> Values);

public enum CatalogAttributeSaveStatus
{
    Saved,
    ProductNotFound,
    InvalidCategory,
    InvalidValue,
    InvalidVariant
}

public sealed record CatalogAttributeSaveResult(
    CatalogAttributeSaveStatus Status,
    string? Error = null);

public sealed record CatalogAttributeFilter(string AttributeKey, string OptionKey);

public interface ICatalogAttributeService
{
    Task<IReadOnlyList<PublicCatalogCategory>> GetPublicCategoriesAsync(CancellationToken cancellationToken);
    Task<Guid?> FindActiveCategoryIdAsync(string category, CancellationToken cancellationToken);
    Task<IReadOnlyList<CatalogAttributeDefinition>> GetCategorySchemaAsync(
        Guid categoryId, CancellationToken cancellationToken);
    Task<CatalogProductAttributeState?> GetProductAttributesAsync(
        Guid userId, Guid vendorId, Guid productId, CancellationToken cancellationToken);
    Task<CatalogAttributeSaveResult> SaveProductAttributesAsync(
        Guid userId, Guid vendorId, Guid productId, SaveCatalogProductAttributes request,
        CancellationToken cancellationToken);
    Task<bool> ValidateFiltersAsync(
        Guid? categoryId, IReadOnlyList<CatalogAttributeFilter> filters,
        CancellationToken cancellationToken);
}

public static class CatalogAttributeRules
{
    public static bool HasValidInputShape(
        CatalogAttributeValueInput value, string valueType, bool isControlled = false)
    {
        if (string.IsNullOrWhiteSpace(value.AttributeKey) ||
            value.AttributeKey.Length > 64 ||
            !char.IsAsciiLetterLower(value.AttributeKey[0]) ||
            !value.AttributeKey.All(c => char.IsAsciiLetterLower(c) || char.IsAsciiDigit(c) || c == '_'))
            return false;

        var present = (value.OptionKey is not null ? 1 : 0)
            + (value.TextValue is not null ? 1 : 0)
            + (value.NumberValue is not null ? 1 : 0)
            + (value.BooleanValue is not null ? 1 : 0)
            + (value.RawValue is not null ? 1 : 0);
        if (present != 1) return false;

        if (value.OptionKey is not null)
            return IsOptionKey(value.OptionKey);
        if (value.RawValue is not null)
            return value.RawValue.Length <= 500 && !string.IsNullOrWhiteSpace(value.RawValue);
        if (isControlled) return false;

        return valueType switch
        {
            "text" => value.TextValue is { Length: <= 500 } text && !string.IsNullOrWhiteSpace(text),
            "number" => value.NumberValue is decimal number &&
                        number is >= -99_999_999_999_999.9999m and <= 99_999_999_999_999.9999m &&
                        decimal.Round(number, 4) == number,
            "boolean" => value.BooleanValue is not null,
            _ => false
        };
    }

    public static bool IsOptionKey(string value) =>
        value.Length is > 0 and <= 64 &&
        (char.IsAsciiLetterLower(value[0]) || char.IsAsciiDigit(value[0])) &&
        value.All(c => char.IsAsciiLetterLower(c) || char.IsAsciiDigit(c) || c is '_' or '-');

    public static bool IsScopeAllowed(string mappedScope, string requestedScope) =>
        (requestedScope, mappedScope) is
            ("product", "product") or
            ("product", "either") or
            ("variant", "variant") or
            ("variant", "either");

    public static bool IsValidFilter(CatalogAttributeFilter filter) =>
        !string.IsNullOrWhiteSpace(filter.AttributeKey)
        && filter.AttributeKey.Length <= 64
        && char.IsAsciiLetterLower(filter.AttributeKey[0])
        && filter.AttributeKey.All(c => char.IsAsciiLetterLower(c) || char.IsAsciiDigit(c) || c == '_')
        && IsOptionKey(filter.OptionKey);
}
