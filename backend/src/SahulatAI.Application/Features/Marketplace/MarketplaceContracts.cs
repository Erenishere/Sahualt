using SahulatAI.Application.Features.Catalog;

namespace SahulatAI.Application.Features.Marketplace;

public sealed record PublicProductSummary(
    Guid ProductId,
    string Name,
    Guid VendorId,
    string VendorName,
    string VendorSlug,
    string? Category,
    decimal StartingPrice,
    string Currency,
    string Availability,
    int? AvailableStock,
    bool AllowsOffers,
    Guid? PrimaryImageId,
    Guid? MatchedListingId = null,
    Guid? MatchedVariantId = null,
    string? MatchedColor = null,
    string? MatchedSize = null);

public sealed record PublicCatalogSearchFilters(
    Guid? CategoryId = null,
    decimal? MinimumPrice = null,
    decimal? MaximumPrice = null,
    string? Currency = null,
    bool InStock = false,
    IReadOnlyList<CatalogAttributeFilter>? Attributes = null,
    string Sort = "relevance");

public sealed record FashionClipProductResult(
    PublicProductSummary Product,
    Guid MatchedImageId,
    double Similarity);

public sealed record FashionClipCatalogSearchPage(
    string Model,
    string EmbeddingVersion,
    string? Query,
    IReadOnlyList<FashionClipProductResult> Results,
    string? Transcript = null, IReadOnlyList<string>? Modalities = null, string? Language = null,
    Guid? SearchId = null, string? NextCursor = null, int? TotalCount = null);

public sealed class FashionClipCursorException : Exception { }

public interface IFashionClipCatalogSearchService
{
    Task<FashionClipCatalogSearchPage> ContinueAsync(string cursor, CancellationToken cancellationToken);

    Task<FashionClipCatalogSearchPage> SearchMultimodalAsync(
        string? query, byte[]? image, string? mediaType, bool reviewedVoice, string language,
        string? category, string? vendorSlug, int limit,
        PublicCatalogSearchFilters filters, CancellationToken cancellationToken);

    Task<FashionClipCatalogSearchPage> SearchTextAsync(
        string query, string? category, string? vendorSlug, int limit,
        PublicCatalogSearchFilters filters, CancellationToken cancellationToken);

    Task<FashionClipCatalogSearchPage> SearchImageAsync(
        byte[] image, string mediaType, string? category, string? vendorSlug, int limit,
        PublicCatalogSearchFilters filters, CancellationToken cancellationToken);
}

public sealed record PublicListing(
    Guid ListingId,
    Guid VariantId,
    string VariantCode,
    string? Sku,
    string? Color,
    string? Size,
    decimal Price,
    string Currency,
    string Availability,
    int? AvailableStock,
    bool AllowsOffers);

public sealed record PublicProductDetails(
    Guid ProductId,
    string Name,
    string Description,
    Guid VendorId,
    string VendorName,
    string VendorSlug,
    string? VendorDescription,
    string? Category,
    Guid? PrimaryImageId,
    IReadOnlyList<PublicListing> Listings,
    IReadOnlyList<PublicProductImage>? Images = null,
    IReadOnlyList<PublicProductSpecification>? Specifications = null);

public sealed record PublicProductImage(Guid ImageId);

public sealed record PublicProductSpecification(
    string Key, string Name, string Value, Guid? VariantId = null);

public sealed record PublicProductPage(
    IReadOnlyList<PublicProductSummary> Items, Guid? NextAfter,
    long? TotalCount = null, string? AppliedSort = null, Guid? SearchId = null);

public interface IPublicCatalogReader
{
    Task<PublicProductPage> SearchAsync(string? query, string? category, string? vendorSlug,
      Guid? after, int limit, PublicCatalogSearchFilters? filters, CancellationToken cancellationToken);
    Task<IReadOnlyList<PublicProductSummary>> ListSummariesByProductIdsAsync(
        IReadOnlyList<Guid> productIds, CancellationToken cancellationToken);
    Task<PublicProductDetails?> GetAsync(Guid productId, Guid? preferredListingId,
        CancellationToken cancellationToken);
    Task<bool> WasArchivedAfterPublicationAsync(Guid productId, CancellationToken cancellationToken);
    Task<ProductImageContent?> GetImageAsync(Guid productId, Guid imageId,
        CancellationToken cancellationToken);
}

public sealed record AccountProfile(
    Guid UserId,
    string Email,
    string DisplayName,
    string? Phone,
    IReadOnlyList<CustomerAddress> Addresses, DateTimeOffset? EmailVerifiedAt = null);

public sealed record CustomerAddress(
    Guid AddressId,
    string Label,
    string RecipientName,
    string Phone,
    string AddressLine1,
    string? AddressLine2,
    string City,
    string? Province,
    string? PostalCode,
    bool IsDefault, DateTimeOffset? UpdatedAt = null);

public sealed record UpdateAccountProfile(string DisplayName, string? Phone);
public sealed record SaveCustomerAddress(
    Guid? AddressId,
    string Label,
    string RecipientName,
    string Phone,
    string AddressLine1,
    string? AddressLine2,
    string City,
    string? Province,
    string? PostalCode,
    bool IsDefault, DateTimeOffset? ExpectedUpdatedAt = null);

public sealed record OfferRecord(
    Guid OfferId,
    string OfferNumber,
    Guid ListingId,
    Guid ProductId,
    string ProductName,
    Guid VendorId,
    string VendorName,
    decimal ListedPrice,
    decimal OfferedPrice,
    decimal? CounterPrice,
    string Currency,
    string Status,
    string? CustomerMessage,
    DateTimeOffset ExpiresAt,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt,
    int RoundNo = 1, int MaxRounds = 0, Guid? RuleId = null, int? RuleVersion = null, IReadOnlyList<OfferEvent>? Events = null);

public sealed record CreateOffer(Guid ListingId, decimal OfferedPrice, string? Message, Guid? IdempotencyKey = null);
public sealed record VendorOfferDecision(string Action, decimal? CounterPrice, DateTimeOffset? ExpectedUpdatedAt = null);

public sealed record CheckoutItem(Guid ListingId, int Quantity);
public sealed record DeliveryDetails(
    string Name,
    string Phone,
    string AddressLine1,
    string? AddressLine2,
    string City,
    string? Province,
    string? PostalCode);
public sealed record PlaceOrder(
    Guid IdempotencyKey,
    IReadOnlyList<CheckoutItem> Items,
    Guid? AcceptedOfferId,
    string PaymentMethod,
    DeliveryDetails Delivery,
    string? PromotionCode = null,
    string? ExpectedQuote = null);

public sealed record OrderItemRecord(
    Guid OrderItemId,
    Guid ListingId,
    Guid ProductId,
    Guid VariantId,
    string ItemName,
    string VariantCode,
    string? Sku,
    decimal UnitPrice,
    string Currency,
    int Quantity,
    decimal DiscountTotal,
    decimal LineTotal);

public sealed record OrderRecord(
    Guid OrderId,
    string OrderNumber,
    Guid CustomerUserId,
    Guid VendorId,
    string VendorName,
    string Status,
    string PaymentMethod,
    string PaymentStatus,
    string Currency,
    decimal Subtotal,
    decimal DiscountTotal,
    decimal DeliveryTotal,
    decimal Total,
    DeliveryDetails Delivery,
    DateTimeOffset PlacedAt,
    DateTimeOffset UpdatedAt,
    IReadOnlyList<OrderItemRecord> Items,
    IReadOnlyList<OrderStatusEvent>? Events = null,
    OrderShipment? Shipment = null,
    IReadOnlyList<OrderReview>? Reviews = null,
    DateTimeOffset? CodCollectedAt = null);

public enum CommerceWriteResult
{
    Updated,
    NotFound,
    Conflict,
    InsufficientStock,
    InvalidTransition
}

public interface IAccountStore
{
    Task<CommerceWriteResult> ArchiveAddressAsync(Guid userId,Guid addressId,DateTimeOffset? expectedUpdatedAt,CancellationToken token);
    Task<IReadOnlyList<FollowedStore>?> GetFollowedStoresAsync(Guid userId,CancellationToken token);
    Task<CommerceWriteResult> FollowStoreAsync(Guid userId,Guid vendorId,bool follow,CancellationToken token);
    Task<AccountProfile?> GetProfileAsync(Guid userId, CancellationToken cancellationToken);
    Task<CommerceWriteResult> UpdateProfileAsync(Guid userId, UpdateAccountProfile profile,
        CancellationToken cancellationToken);
    Task<CustomerAddress?> SaveAddressAsync(Guid userId, SaveCustomerAddress address,
        CancellationToken cancellationToken);
}

public interface ICommerceStore
{
    Task<CommerceWriteResult> SaveShipmentAsync(Guid userId, Guid vendorId, Guid orderId, SaveOrderShipment request, CancellationToken cancellationToken);
    Task<CommerceWriteResult> RecordCodCollectionAsync(Guid userId, Guid vendorId, Guid orderId, RecordCodCollection request, CancellationToken cancellationToken);
    Task<CommerceWriteResult> SubmitReviewAsync(Guid userId, Guid orderId, Guid itemId, SubmitOrderReview request, CancellationToken cancellationToken);
    Task<Guid?> FindReviewableOrderAsync(Guid userId, Guid productId, CancellationToken cancellationToken);
    Task<IReadOnlyList<OfferRecord>> GetCustomerOffersAsync(Guid userId, string? status,
        int limit, CancellationToken cancellationToken, Guid? before = null);
    Task<OfferRecord?> GetCustomerOfferAsync(Guid userId, Guid offerId,
        CancellationToken cancellationToken);
    Task<CommerceWriteResult> CounterOfferAsync(Guid userId, Guid offerId, BuyerCounterOffer request, CancellationToken cancellationToken);
    Task<VendorOfferRules?> GetOfferRulesAsync(Guid userId, Guid vendorId, CancellationToken cancellationToken);
    Task<CommerceWriteResult> SaveOfferRulesAsync(Guid userId, Guid vendorId, SaveOfferRules request, CancellationToken cancellationToken);
    Task<OfferRecord?> CreateOfferAsync(Guid userId, CreateOffer request,
        CancellationToken cancellationToken);
    Task<CommerceWriteResult> WithdrawOfferAsync(Guid userId, Guid offerId,
        CancellationToken cancellationToken);
    Task<CommerceWriteResult> AcceptCounterOfferAsync(Guid userId, Guid offerId,
        CancellationToken cancellationToken, DateTimeOffset? expectedUpdatedAt = null);
    Task<IReadOnlyList<OfferRecord>> GetVendorOffersAsync(Guid userId, Guid vendorId,
        string? status, int limit, CancellationToken cancellationToken, Guid? before = null);
    Task<CommerceWriteResult> DecideOfferAsync(Guid userId, Guid vendorId, Guid offerId,
        VendorOfferDecision decision, CancellationToken cancellationToken);
    Task<OrderRecord?> PlaceOrderAsync(Guid userId, PlaceOrder request,
        CancellationToken cancellationToken);
    Task<IReadOnlyList<OrderRecord>> GetCustomerOrdersAsync(Guid userId, string? status,
        int limit, CancellationToken cancellationToken, Guid? before = null);
    Task<OrderRecord?> GetCustomerOrderAsync(Guid userId, Guid orderId,
        CancellationToken cancellationToken);
    Task<CommerceWriteResult> CancelCustomerOrderAsync(Guid userId, Guid orderId,
        CancellationToken cancellationToken);
    Task<IReadOnlyList<OrderRecord>> GetVendorOrdersAsync(Guid userId, Guid vendorId,
        string? status, int limit, CancellationToken cancellationToken);
    Task<CommerceWriteResult> TransitionVendorOrderAsync(Guid userId, Guid vendorId,
        Guid orderId, string nextStatus, CancellationToken cancellationToken);
    Task<VendorCommerceSummary?> GetVendorSummaryAsync(Guid userId, Guid vendorId,
        CancellationToken cancellationToken);
    Task<VendorAnalytics?> GetVendorAnalyticsAsync(Guid userId, Guid vendorId, int periodDays,
        CancellationToken cancellationToken);
}

public sealed record VendorCommerceSummary(
    int PendingOffers,
    int OpenOrders,
    int LowStockListings,
    int UnknownStockListings);

public sealed record VendorStoreProfile(
    Guid VendorId, string DisplayName, string Slug, string? Description, bool AllowCustomerOffers,
    StorefrontDetails? Details = null);

public sealed record UpdateVendorStoreProfile(
    string DisplayName, string? Description, bool AllowCustomerOffers, StorefrontDetails? Details = null);

public interface IVendorSettingsStore
{
    Task<VendorStoreProfile?> GetAsync(Guid userId, Guid vendorId, CancellationToken cancellationToken);
    Task<CommerceWriteResult> UpdateAsync(Guid userId, Guid vendorId, UpdateVendorStoreProfile profile,
        CancellationToken cancellationToken);
}

public sealed record CurrencyAmount(string Currency, decimal Amount);
public sealed record TopProductMetric(Guid ProductId, string Name, string Currency, int Quantity, decimal Revenue);
public sealed record VendorAnalytics(
    int PeriodDays,
    int OrdersPlaced,
    int OrdersCompleted,
    IReadOnlyList<CurrencyAmount> Revenue,
    IReadOnlyList<CurrencyAmount> AverageOrderValue,
    int OffersReceived,
    int OffersAccepted,
    int OffersConverted,
    IReadOnlyList<TopProductMetric> TopProducts);

public sealed class CommerceUnavailableException : Exception { }
public sealed class IdempotencyConflictException : Exception { }

public static class CommerceRules
{
    public static bool CanCustomerCancel(string currentStatus) => currentStatus is "placed" or "confirmed";

    public static bool CanVendorTransition(string currentStatus, string nextStatus) =>
        (currentStatus, nextStatus) is
            ("placed", "confirmed") or
            ("confirmed", "processing") or
            ("processing", "shipped") or
            ("shipped", "completed") or
            ("placed", "cancelled") or
            ("confirmed", "cancelled") or
            ("processing", "cancelled");

    public static decimal NegotiatedDiscount(decimal currentUnitPrice, decimal negotiatedUnitPrice, int quantity) =>
        Math.Max(0, currentUnitPrice - negotiatedUnitPrice) * quantity;
}
