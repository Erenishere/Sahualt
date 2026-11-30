namespace SahulatAI.Application.Features.Marketplace;

public sealed record PublicReview(Guid ReviewId, Guid ProductId, string ProductName,
    int Rating, string Body, DateTimeOffset CreatedAt);

public sealed record PublicReviewPage(decimal? AverageRating, long ReviewCount,
    IReadOnlyList<PublicReview> Items, Guid? NextAfter);

public interface IPublicReviewReader
{
    Task<PublicReviewPage?> GetAsync(Guid? productId, string? storeSlug, int? rating,
        string sort, Guid? after, int limit, CancellationToken cancellationToken);
}
