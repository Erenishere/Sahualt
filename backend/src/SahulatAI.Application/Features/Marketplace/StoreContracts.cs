namespace SahulatAI.Application.Features.Marketplace;

public sealed record PublicStoreProfile(
    Guid VendorId, string DisplayName, string Slug, string? Description, bool AllowCustomerOffers,
    StorefrontDetails? Details = null, decimal? AverageRating = null, long ReviewCount = 0, long FollowerCount = 0);

public sealed record StorefrontDetails(string? City, string? LogoUrl, string? BannerUrl, string? Policies);

public interface IPublicStoreReader
{
    Task<PublicStoreProfile?> GetAsync(string slug, CancellationToken cancellationToken);
}

public sealed record VendorStoreSetup(bool HasProfile, int Products, int PublishedProducts,
    int EligibleListings, int IndexedImages, int FailedImages, DateTimeOffset ObservedAt);

public interface IVendorStoreSetupReader
{
    Task<VendorStoreSetup?> GetAsync(Guid userId, Guid vendorId, CancellationToken cancellationToken);
}

public static class StoreRules
{
    public static bool ValidSlug(string? slug) => slug is { Length: > 0 and <= 200 } &&
        System.Text.RegularExpressions.Regex.IsMatch(slug, "^[a-z0-9]+(-[a-z0-9]+)*$");
}
