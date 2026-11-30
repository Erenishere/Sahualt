namespace SahulatAI.Application.Features.Marketplace;

public sealed record CartItemInput(Guid ListingId, int Quantity, Guid? AcceptedOfferId = null, bool UseListedPrice = false);
public sealed record ChangeCartItem(long ExpectedRevision, CartItemInput Item);
public sealed record MergeCartItems(IReadOnlyList<CartItemInput> Items);
public sealed record ChangeCartPromotion(long ExpectedRevision, string? Code);
public sealed record CartLine(
    Guid ListingId, Guid ProductId, Guid VendorId, string ProductName, string VendorName, string VendorSlug,
    string? VariantLabel, Guid? ImageId, int Quantity, decimal? UnitPrice, decimal? LineTotal,
    int? AvailableStock, string? BlockedReason, Guid? AcceptedOfferId, Guid? CartItemId = null, decimal? ListedUnitPrice = null);
public sealed record CartPricing(decimal Subtotal, decimal DiscountTotal, decimal DeliveryTotal, decimal Total,
    decimal BaseDeliveryFee, decimal? FreeDeliveryThreshold, string? PromotionCode, string Fingerprint);
public sealed record CartGroup(Guid VendorId, string VendorName, string VendorSlug, string Currency,
    IReadOnlyList<CartLine> Lines, CartPricing? Pricing, string? PricingError, Guid? AcceptedOfferId, string? PromotionCode = null);
public sealed record SavedCartProduct(Guid ProductId, string ProductName, Guid VendorId,
    string VendorName, string VendorSlug, Guid? ImageId, decimal? StartingPrice, bool Available);
public sealed record CustomerCart(long Revision, IReadOnlyList<CartGroup> Groups, IReadOnlyList<SavedCartProduct> SavedItems);
public sealed record CheckoutQuoteRequest(IReadOnlyList<CheckoutItem> Items, Guid? AcceptedOfferId = null, string? PromotionCode = null);
public sealed record CheckoutQuote(Guid VendorId, string Currency, IReadOnlyList<CheckoutItem> Items,
    Guid? AcceptedOfferId, CartPricing Pricing);
public sealed record CartCheckout(Guid VendorId, Guid IdempotencyKey, string ExpectedQuote, DeliveryDetails Delivery);

public enum CartWriteStatus { Updated, Forbidden, Conflict, Unavailable, InvalidPromotion }
public sealed record CartWriteResult(CartWriteStatus Status, string? Error = null);

public interface ICartStore
{
    Task<CustomerCart?> GetAsync(Guid userId, CancellationToken cancellationToken);
    Task<CustomerCart> PreviewAsync(IReadOnlyList<CartItemInput> items, CancellationToken cancellationToken);
    Task<CartWriteResult> SetItemAsync(Guid userId, ChangeCartItem request, CancellationToken cancellationToken);
    Task<CartWriteResult> RemoveItemAsync(Guid userId, Guid listingId, long revision, CancellationToken cancellationToken);
    Task<CartWriteResult> MergeAsync(Guid userId, MergeCartItems request, CancellationToken cancellationToken);
    Task<CartWriteResult> SetPromotionAsync(Guid userId, Guid vendorId, ChangeCartPromotion request, CancellationToken cancellationToken);
    Task<CheckoutQuote?> QuoteAsync(Guid userId, CheckoutQuoteRequest request, CancellationToken cancellationToken);
    Task<CartWriteResult> SaveForLaterAsync(Guid userId, Guid listingId, long revision, CancellationToken cancellationToken);
    Task<CartWriteResult> RemoveSavedAsync(Guid userId, Guid productId, long revision, CancellationToken cancellationToken);
    Task<PlaceOrder?> PrepareCheckoutAsync(Guid userId, CartCheckout request, CancellationToken cancellationToken);
    Task CompleteCheckoutAsync(Guid userId, Guid idempotencyKey, Guid orderId, CancellationToken cancellationToken);
}

public sealed record DeliveryPricingPolicy(decimal Fee, decimal? FreeThreshold);
public sealed record PromotionPricing(string Code, string Kind, decimal Value, decimal MinimumSubtotal, decimal? MaximumDiscount);

public static class CartRules
{
    public const int MaxLines = 20;
    public const int MaxQuantity = 100;
    public const decimal DefaultFreeDeliveryThreshold = 2500m;
    public static decimal Money(decimal value) => decimal.Round(value, 2, MidpointRounding.AwayFromZero);
    public static (decimal Discount, decimal Delivery, decimal Total) Price(
        decimal subtotal, decimal agreedDiscount, DeliveryPricingPolicy policy, PromotionPricing? promotion)
    {
        if (subtotal < 0 || agreedDiscount < 0 || agreedDiscount > subtotal || policy.Fee < 0 ||
            policy.FreeThreshold is < 0 || (promotion is not null &&
                (promotion.Value <= 0 || promotion.MinimumSubtotal < 0 || promotion.MaximumDiscount is < 0 ||
                 promotion.Kind is not ("percent" or "fixed") || promotion.Kind == "percent" && promotion.Value > 100)))
            throw new ArgumentException("Invalid pricing configuration.");
        if (promotion is not null && agreedDiscount > 0) throw new ArgumentException("Promo codes cannot be combined with an agreed offer.");
        if (promotion is not null && subtotal < promotion.MinimumSubtotal) throw new ArgumentException("The minimum subtotal for this promo code has not been reached.");
        var promoDiscount = promotion is null ? 0
            : promotion.Kind == "percent" ? Money(subtotal * promotion.Value / 100m) : promotion.Value;
        if (promotion?.MaximumDiscount is decimal cap) promoDiscount = Math.Min(promoDiscount, cap);
        var discount = Money(Math.Min(subtotal, agreedDiscount + promoDiscount));
        var net = subtotal - discount;
        var delivery = policy.FreeThreshold is decimal threshold && net >= threshold ? 0 : policy.Fee;
        return (discount, Money(delivery), Money(net + delivery));
    }
}

public sealed class CartConflictException(string message) : Exception(message);
public sealed class QuoteChangedException : Exception { }
