using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Npgsql;
using SahulatAI.Application.Features.Marketplace;

namespace SahulatAI.Infrastructure.Persistence;

internal sealed record PricingLine(Guid ListingId, decimal Price, int Quantity);

internal static class PostgresCheckoutPricing
{
    public static async Task<CartPricing> ComputeAsync(NpgsqlConnection connection, NpgsqlTransaction? transaction,
        Guid userId, Guid vendorId, string currency, IReadOnlyList<PricingLine> lines,
        Guid? acceptedOfferId, decimal agreedDiscount, string? promotionCode, CancellationToken token)
    {
        var policy = new DeliveryPricingPolicy(0, currency == "PKR" ? CartRules.DefaultFreeDeliveryThreshold : null);
        await using (var command = new NpgsqlCommand("""
            SELECT delivery_fee, free_delivery_threshold FROM commerce.vendor_delivery_policies
            WHERE vendor_id = @vendor AND currency = @currency
            """, connection, transaction))
        {
            command.Parameters.AddWithValue("vendor", vendorId);
            command.Parameters.AddWithValue("currency", currency);
            await using var reader = await command.ExecuteReaderAsync(token);
            if (await reader.ReadAsync(token)) policy = new(reader.GetDecimal(0), reader.IsDBNull(1) ? null : reader.GetDecimal(1));
        }
        PromotionPricing? promotion = null;
        if (!string.IsNullOrWhiteSpace(promotionCode))
        {
            if (acceptedOfferId is not null) throw new CartConflictException("Promo codes cannot be combined with an agreed offer.");
            await using var command = new NpgsqlCommand("""
                SELECT code, discount_kind, discount_value, minimum_subtotal, maximum_discount
                FROM commerce.promotion_codes WHERE code = @code AND status = 'active' AND currency = @currency
                  AND (vendor_id IS NULL OR vendor_id = @vendor) AND starts_at <= now() AND ends_at > now()
                """, connection, transaction);
            command.Parameters.AddWithValue("code", promotionCode);
            command.Parameters.AddWithValue("currency", currency);
            command.Parameters.AddWithValue("vendor", vendorId);
            await using var reader = await command.ExecuteReaderAsync(token);
            if (!await reader.ReadAsync(token)) throw new CartConflictException("This promo code is invalid, expired or unavailable for this store.");
            promotion = new(reader.GetString(0), reader.GetString(1), reader.GetDecimal(2), reader.GetDecimal(3), reader.IsDBNull(4) ? null : reader.GetDecimal(4));
        }
        var subtotal = CartRules.Money(lines.Sum(line => line.Price * line.Quantity));
        (decimal Discount, decimal Delivery, decimal Total) amounts;
        try { amounts = CartRules.Price(subtotal, agreedDiscount, policy, promotion); }
        catch (ArgumentException error) { throw new CartConflictException(error.Message); }
        var canonical = JsonSerializer.Serialize(new
        {
            userId, vendorId, currency, acceptedOfferId,
            agreedDiscount = agreedDiscount.ToString("0.00", CultureInfo.InvariantCulture), policy, promotion,
            lines = lines.OrderBy(line => line.ListingId.ToString("D"), StringComparer.Ordinal)
                .Select(line => new { line.ListingId, line.Quantity, price = line.Price.ToString("0.00", CultureInfo.InvariantCulture) })
        });
        var fingerprint = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(canonical)));
        return new(subtotal, amounts.Discount, amounts.Delivery, amounts.Total, policy.Fee,
            policy.FreeThreshold, promotion?.Code, fingerprint);
    }
}
