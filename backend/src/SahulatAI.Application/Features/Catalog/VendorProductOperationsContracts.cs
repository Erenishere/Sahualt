namespace SahulatAI.Application.Features.Catalog;

public sealed record ProductReadiness(
    string ProductStatus, int EligibleListings, int UnknownStockListings,
    int ActiveImages, int IndexedImages, int PendingImages, int FailedImages,
    DateTimeOffset ObservedAt);

public interface IVendorProductOperations
{
    Task<ProductReadiness?> GetReadinessAsync(Guid userId, Guid vendorId, Guid productId,
        CancellationToken cancellationToken);
    Task<bool> TransitionAsync(Guid userId, Guid vendorId, Guid productId, string action,
        CancellationToken cancellationToken);
}

public static class ProductLifecycle
{
    public static string? Target(string action) => action switch
    {
        "pause" => "paused", "restore" => "draft", "archive" => "archived", _ => null
    };

    public static string[] SourceStatuses(string action) => action switch
    {
        "pause" => ["published"], "restore" => ["paused"],
        "archive" => ["draft", "published", "paused"], _ => []
    };

    public static bool Allows(string status, string action) => SourceStatuses(action).Contains(status);
}
