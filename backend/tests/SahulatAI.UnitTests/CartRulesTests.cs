using SahulatAI.Application.Features.Marketplace;

namespace SahulatAI.UnitTests;

public sealed class CartRulesTests
{
    [Theory]
    [InlineData(2000, 150, 2500, 0, 150, 2150)]
    [InlineData(2500, 150, 2500, 0, 0, 2500)]
    [InlineData(3000, 150, 2500, 300, 0, 2700)]
    [InlineData(2600, 150, 2500, 260, 150, 2490)]
    public void DeliveryAndPromoTotalsAreDerivedFromDiscountedSubtotal(decimal subtotal, decimal fee, decimal threshold,
        decimal expectedDiscount, decimal expectedDelivery, decimal expectedTotal)
    {
        var promotion = expectedDiscount == 0 ? null : new PromotionPricing("FIXTURE10", "percent", 10, 0, null);
        var result = CartRules.Price(subtotal, 0, new(fee, threshold), promotion);
        Assert.Equal(expectedDiscount, result.Discount);
        Assert.Equal(expectedDelivery, result.Delivery);
        Assert.Equal(expectedTotal, result.Total);
    }

    [Fact]
    public void DiscountsAreCappedAndMoneyRoundsOnceAtTheServer()
    {
        Assert.Equal(3.33m, CartRules.Price(33.33m, 0, new(0, null), new("FIXTURE", "percent", 10, 0, null)).Discount);
        Assert.Equal(5m, CartRules.Price(100, 0, new(0, null), new("FIXTURE", "percent", 50, 0, 5)).Discount);
        Assert.Equal(0m, CartRules.Price(100, 0, new(0, null), new("FIXTURE", "fixed", 150, 0, null)).Total);
        Assert.Throws<ArgumentException>(() => CartRules.Price(100, 0, new(0, null), new("FIXTURE", "fixed", 10, 200, null)));
        Assert.Throws<ArgumentException>(() => CartRules.Price(100, 20, new(0, null), new("FIXTURE", "percent", 10, 0, null)));
    }
}
