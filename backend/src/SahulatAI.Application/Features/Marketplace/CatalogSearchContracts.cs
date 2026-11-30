namespace SahulatAI.Application.Features.Marketplace;

public sealed record CatalogSearchPage(
    string Mode,
    string? Query,
    IReadOnlyList<PublicProductSummary> Items,
    Guid? NextAfter,
    Guid? SearchId = null);

public interface ICatalogSearchService
{
    Task<CatalogSearchPage> SearchAsync(
        string? query,
        string mode,
        string? category,
        string? vendorSlug,
        int limit,
        CancellationToken cancellationToken,
        Guid? after = null);

    Task<CatalogSearchPage> SearchByImageAsync(
        byte[] image,
        string mediaType,
        int limit,
        CancellationToken cancellationToken);

}
