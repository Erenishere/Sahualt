using System.Security.Claims;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Npgsql;
using SahulatAI.Application.Features.Marketplace;

namespace SahulatAI.Api.Controllers;

[ApiController]
[Authorize]
[RequestSizeLimit(16_384)]
[Route("api/v1/cart")]
public sealed class CartController(ICartStore cart, ICommerceStore commerce) : ControllerBase
{
    [HttpGet]
    public Task<IActionResult> Get(CancellationToken token) => Invoke(async () =>
        await cart.GetAsync(UserId(), token) is { } result ? Ok(result) : Forbid());

    [HttpPost("preview")]
    [AllowAnonymous]
    [EnableRateLimiting("public-read")]
    [RequestSizeLimit(16_384)]
    public Task<IActionResult> Preview([FromBody] MergeCartItems? request, CancellationToken token)
    {
        if (!ValidItems(request?.Items) || request!.Items.Any(item => item.AcceptedOfferId is not null || item.UseListedPrice))
            return Task.FromResult<IActionResult>(BadRequest(new ProblemDetails { Title = "Valid guest cart items are required.", Status = 400 }));
        return Invoke(async () => Ok(await cart.PreviewAsync(request.Items, token)));
    }

    [HttpPut("items/{listingId:guid}")]
    [EnableRateLimiting("commerce-write")]
    public Task<IActionResult> Set(Guid listingId, [FromBody] ChangeCartItem? request, CancellationToken token)
    {
        if (request is null || request.ExpectedRevision < 0 || request.Item is null || listingId != request.Item.ListingId || !ValidItems([request.Item]))
            return Invalid();
        return Invoke(async () => Result(await cart.SetItemAsync(UserId(), request, token)));
    }

    [HttpDelete("items/{listingId:guid}")]
    [EnableRateLimiting("commerce-write")]
    public Task<IActionResult> Remove(Guid listingId, [FromQuery] long revision, CancellationToken token) =>
        revision < 0 ? Invalid() : Invoke(async () => Result(await cart.RemoveItemAsync(UserId(), listingId, revision, token)));

    [HttpPost("merge")]
    [EnableRateLimiting("commerce-write")]
    [RequestSizeLimit(16_384)]
    public Task<IActionResult> Merge([FromBody] MergeCartItems? request, CancellationToken token) =>
        !ValidItems(request?.Items) ? Invalid() : Invoke(async () => Result(await cart.MergeAsync(UserId(), request!, token)));

    [HttpPut("vendors/{vendorId:guid}/promotion")]
    [EnableRateLimiting("commerce-write")]
    public Task<IActionResult> Promotion(Guid vendorId, [FromBody] ChangeCartPromotion? request, CancellationToken token)
    {
        if (request is null || request.ExpectedRevision < 0) return Invalid();
        var code = string.IsNullOrWhiteSpace(request.Code) ? null : request.Code.Trim().ToUpperInvariant();
        if (code is not null && !Regex.IsMatch(code, "^[A-Z0-9][A-Z0-9_-]{2,31}$")) return Invalid();
        return Invoke(async () => Result(await cart.SetPromotionAsync(UserId(), vendorId, request with { Code = code }, token)));
    }

    [HttpPost("items/{listingId:guid}/save")]
    [EnableRateLimiting("commerce-write")]
    public Task<IActionResult> Save(Guid listingId, [FromQuery] long revision, CancellationToken token) =>
        revision < 0 ? Invalid() : Invoke(async () => Result(await cart.SaveForLaterAsync(UserId(), listingId, revision, token)));

    [HttpDelete("saved/{productId:guid}")]
    [EnableRateLimiting("commerce-write")]
    public Task<IActionResult> RemoveSaved(Guid productId, [FromQuery] long revision, CancellationToken token) =>
        revision < 0 ? Invalid() : Invoke(async () => Result(await cart.RemoveSavedAsync(UserId(), productId, revision, token)));

    [HttpPost("quote")]
    [EnableRateLimiting("public-read")]
    public Task<IActionResult> Quote([FromBody] CheckoutQuoteRequest? request, CancellationToken token)
    {
        if (request is null || request.Items is null || request.Items.Any(item => item is null) || !ValidItems(request.Items.Select(item => new CartItemInput(item.ListingId, item.Quantity)).ToArray()) ||
            request.PromotionCode is not null && !Regex.IsMatch(request.PromotionCode, "^[A-Z0-9][A-Z0-9_-]{2,31}$")) return Invalid();
        return Invoke(async () => await cart.QuoteAsync(UserId(), request, token) is { } quote ? Ok(quote)
            : Conflict(new ProblemDetails { Title = "Checkout is unavailable or stock changed. Refresh and review your items.", Status = 409 }));
    }

    [HttpPost("checkout")]
    [EnableRateLimiting("commerce-write")]
    [RequestSizeLimit(16_384)]
    public Task<IActionResult> Checkout([FromBody] CartCheckout? request, CancellationToken token)
    {
        if (request is null || request.VendorId == Guid.Empty || request.IdempotencyKey == Guid.Empty || request.ExpectedQuote is not { Length: 64 } ||
            !request.ExpectedQuote.All(char.IsAsciiHexDigit) || !ValidDelivery(request.Delivery)) return Invalid();
        var delivery = request.Delivery;
        var normalized = request with { Delivery = delivery with { Name = delivery.Name.Trim(), Phone = delivery.Phone.Trim(),
            AddressLine1 = delivery.AddressLine1.Trim(), AddressLine2 = Clean(delivery.AddressLine2), City = delivery.City.Trim(),
            Province = Clean(delivery.Province), PostalCode = Clean(delivery.PostalCode) } };
        return Invoke(async () =>
        {
            var orderRequest = await cart.PrepareCheckoutAsync(UserId(), normalized, token);
            if (orderRequest is null) return Forbid();
            var order = await commerce.PlaceOrderAsync(UserId(), orderRequest, token);
            if (order is null) return Conflict(new ProblemDetails { Title = "Stock or offer availability changed. No order was created. Refresh and review your cart.", Status = 409 });
            await cart.CompleteCheckoutAsync(UserId(), request.IdempotencyKey, order.OrderId, token);
            return Ok(order);
        });
    }

    private Guid UserId() => Guid.TryParse(User.FindFirst(ClaimTypes.NameIdentifier)?.Value, out var value) ? value : Guid.Empty;
    private static string? Clean(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();
    private static bool ValidItems(IReadOnlyList<CartItemInput>? items) => items is { Count: <= CartRules.MaxLines } && items.All(item => item is not null) &&
        items.Select(item => item.ListingId).Distinct().Count() == items.Count && items.All(item => item.ListingId != Guid.Empty &&
            item.Quantity is >= 1 and <= CartRules.MaxQuantity && item.AcceptedOfferId != Guid.Empty && !(item.UseListedPrice && item.AcceptedOfferId is not null));
    private static bool Text(string? value, int minimum, int maximum) => value is not null && value.Trim().Length >= minimum &&
        value.Trim().Length <= maximum && !value.Any(char.IsControl);
    private static bool Optional(string? value, int maximum) => value is null || Text(value, 1, maximum);
    private static bool ValidDelivery(DeliveryDetails? value) => value is not null && Text(value.Name, 1, 200) && Text(value.Phone, 7, 32) &&
        Text(value.AddressLine1, 1, 300) && Text(value.City, 1, 100) && Optional(value.AddressLine2, 300) && Optional(value.Province, 100) && Optional(value.PostalCode, 20);
    private Task<IActionResult> Invalid() => Task.FromResult<IActionResult>(BadRequest(new ProblemDetails { Title = "Valid cart items, revision and checkout details are required.", Status = 400 }));
    private IActionResult Result(CartWriteResult result) => result.Status switch
    {
        CartWriteStatus.Updated => NoContent(), CartWriteStatus.Forbidden => Forbid(),
        CartWriteStatus.InvalidPromotion => BadRequest(new ProblemDetails { Title = result.Error, Status = 400 }),
        _ => Conflict(new ProblemDetails { Title = result.Error ?? "Cart changed. Refresh and try again.", Status = 409 })
    };
    private async Task<IActionResult> Invoke(Func<Task<IActionResult>> operation)
    {
        Response.Headers.CacheControl = "no-store";
        try { return await operation(); }
        catch (CommerceUnavailableException) { return StatusCode(503, new ProblemDetails { Title = "Cart is temporarily unavailable.", Status = 503 }); }
        catch (PostgresException error) when (error.SqlState is PostgresErrorCodes.UndefinedTable or PostgresErrorCodes.InsufficientPrivilege)
        { return StatusCode(503, new ProblemDetails { Title = "Cart is not enabled on this server yet.", Status = 503 }); }
        catch (QuoteChangedException) { return Conflict(new ProblemDetails { Title = "Prices or delivery changed. Refresh and review your cart before ordering.", Status = 409 }); }
        catch (IdempotencyConflictException) { return Conflict(new ProblemDetails { Title = "This checkout key belongs to different details. Check your orders before starting again.", Status = 409 }); }
        catch (CartConflictException error) { return Conflict(new ProblemDetails { Title = error.Message, Status = 409 }); }
        catch (PostgresException error) when (error.SqlState is PostgresErrorCodes.SerializationFailure or PostgresErrorCodes.DeadlockDetected)
        { return Conflict(new ProblemDetails { Title = "Your cart changed concurrently. Refresh and retry.", Status = 409 }); }
    }
}
