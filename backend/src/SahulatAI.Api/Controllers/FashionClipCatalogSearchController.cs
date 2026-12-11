using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.Options;
using SahulatAI.Application.Features.Catalog;
using SahulatAI.Application.Features.Marketplace;
using SahulatAI.Infrastructure.ML;

namespace SahulatAI.Api.Controllers;

public sealed record FashionClipTextSearchRequest(
    string? Query,
    string? Category = null,
    string? Vendor = null,
    int Limit = 24,
    decimal? MinimumPrice = null,
    decimal? MaximumPrice = null,
    string Currency = "PKR",
    string[]? Attributes = null);

[ApiController]
[Route("api/v1/catalog/search/experimental/fashionclip")]
public sealed class FashionClipCatalogSearchController(
    IFashionClipCatalogSearchService search,
    ICatalogAttributeService attributes,
    IOptions<FashionClipCatalogOptions> options) : ControllerBase
{
    public sealed record ContinueSearchRequest(string? Cursor);

    [HttpPost("page")]
    [RequestSizeLimit(24_000)]
    [ServiceFilter(typeof(SahulatAI.Api.Services.SearchTelemetryFilter))]
    [EnableRateLimiting("public-read")]
    public async Task<IActionResult> Page([FromBody] ContinueSearchRequest? request, CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = "no-store";
        if (!options.Value.Enabled) return NotFound();
        if (string.IsNullOrWhiteSpace(request?.Cursor)) return InvalidRequest();
        try
        {
            return Ok(await search.ContinueAsync(request.Cursor, cancellationToken));
        }
        catch (FashionClipCursorException)
        {
            return Conflict(new ProblemDetails
            {
                Title = "Search results changed or expired. Start the search again.", Status = 409
            });
        }
        catch (MlInferenceException)
        {
            return SearchUnavailable();
        }
    }

    [HttpPost("text")]
    [ServiceFilter(typeof(SahulatAI.Api.Services.SearchTelemetryFilter))]
    [EnableRateLimiting("public-read")]
    public async Task<IActionResult> Text(
        [FromBody] FashionClipTextSearchRequest? request,
        CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = "no-store";
        if (!options.Value.Enabled) return NotFound();
        if (request is null || string.IsNullOrWhiteSpace(request.Query) || request.Query.Trim().Length > 200 ||
            request.Category?.Length > 100 || request.Vendor?.Length > 200 ||
            request.Limit is < 1 or > 50 || !ValidCommercialFilters(
                request.MinimumPrice, request.MaximumPrice, request.Currency, request.Attributes))
            return InvalidRequest();

        var filters = await BuildFiltersAsync(request.Category, request.MinimumPrice, request.MaximumPrice,
            request.Currency, request.Attributes, cancellationToken);
        if (filters is null) return InvalidAttributes();
        try
        {
            var page = await search.SearchTextAsync(request.Query.Trim(), request.Category, request.Vendor,
                request.Limit, filters, cancellationToken);
            return Ok(page);
        }
        catch (MlInferenceException)
        {
            return SearchUnavailable();
        }
    }

    [HttpPost("image")]
    [ServiceFilter(typeof(SahulatAI.Api.Services.SearchTelemetryFilter))]
    [EnableRateLimiting("public-read")]
    [RequestSizeLimit(5_500_000)]
    [RequestFormLimits(MultipartBodyLengthLimit = 5_500_000)]
    public async Task<IActionResult> Image(
        [FromForm] IFormFile? image,
        [FromForm] string? category,
        [FromForm] string? vendor,
        [FromForm] decimal? minimumPrice,
        [FromForm] decimal? maximumPrice,
        [FromForm] string currency = "PKR",
        [FromForm(Name = "attribute")] string[]? requestedAttributes = null,
        [FromForm] int limit = 24,
        CancellationToken cancellationToken = default)
    {
        Response.Headers.CacheControl = "no-store";
        if (!options.Value.Enabled) return NotFound();
        if (image is null || image.Length is < 1 or > 5 * 1024 * 1024 ||
            image.ContentType?.ToLowerInvariant() is not ("image/jpeg" or "image/png" or "image/webp") ||
            category?.Length > 100 || vendor?.Length > 200 || limit is < 1 or > 50 ||
            !ValidCommercialFilters(minimumPrice, maximumPrice, currency, requestedAttributes))
            return InvalidRequest();

        var filters = await BuildFiltersAsync(category, minimumPrice, maximumPrice, currency,
            requestedAttributes, cancellationToken);
        if (filters is null) return InvalidAttributes();
        await using var stream = image.OpenReadStream();
        using var buffer = new MemoryStream((int)image.Length);
        await stream.CopyToAsync(buffer, cancellationToken);
        try
        {
            var page = await search.SearchImageAsync(buffer.ToArray(), image.ContentType.ToLowerInvariant(),
                category, vendor, limit, filters, cancellationToken);
            return Ok(page);
        }
        catch (MlInferenceException)
        {
            return SearchUnavailable();
        }
    }

    [HttpPost("multimodal")]
    [ServiceFilter(typeof(SahulatAI.Api.Services.SearchTelemetryFilter))]
    [EnableRateLimiting("public-read")]
    [RequestSizeLimit(7_500_000)]
    [RequestFormLimits(MultipartBodyLengthLimit = 7_500_000)]
    public async Task<IActionResult> Multimodal(
        [FromForm] string? query, [FromForm] IFormFile? image, [FromForm] IFormFile? audio,
        [FromForm] string language, [FromForm] string? category, [FromForm] string? vendor,
        [FromForm] decimal? minimumPrice, [FromForm] decimal? maximumPrice,
        [FromForm] string currency = "PKR",
        [FromForm(Name = "attribute")] string[]? requestedAttributes = null,
        [FromForm] int limit = 24, [FromForm] bool reviewedVoice = false, CancellationToken cancellationToken = default)
    {
        Response.Headers.CacheControl = "no-store";
        if (!options.Value.Enabled) return NotFound();
        // Older clients send audio as provenance. Keep their contract without handing the recording to retrieval.
        var hasReviewedVoice = reviewedVoice || audio is not null;
        if ((string.IsNullOrWhiteSpace(query) && image is null) ||
            (hasReviewedVoice && string.IsNullOrWhiteSpace(query)) ||
            query?.Length > 200 || language is not ("en" or "ur" or "sd" or "ps") ||
            (image is not null && (image.Length is < 1 or > 5 * 1024 * 1024 ||
                image.ContentType.ToLowerInvariant() is not ("image/jpeg" or "image/png" or "image/webp"))) ||
            (audio is not null && (audio.Length is < 1 or > 2 * 1024 * 1024 ||
                audio.ContentType.ToLowerInvariant() is not ("audio/wav" or "audio/x-wav"))) ||
            category?.Length > 100 || vendor?.Length > 200 || limit is < 1 or > 50 ||
            !ValidCommercialFilters(minimumPrice, maximumPrice, currency, requestedAttributes))
            return InvalidRequest();
        var filters = await BuildFiltersAsync(category, minimumPrice, maximumPrice, currency,
            requestedAttributes, cancellationToken);
        if (filters is null) return InvalidAttributes();
        try
        {
            return Ok(await search.SearchMultimodalAsync(query, await ReadAsync(image),
                image?.ContentType.ToLowerInvariant(), hasReviewedVoice, language,
                category, vendor, limit, filters, cancellationToken));
        }
        catch (ArgumentException) { return InvalidRequest(); }
        catch (MlInferenceException) { return SearchUnavailable(); }

        async Task<byte[]?> ReadAsync(IFormFile? file)
        {
            if (file is null) return null;
            await using var stream = file.OpenReadStream();
            using var buffer = new MemoryStream((int)file.Length);
            await stream.CopyToAsync(buffer, cancellationToken);
            return buffer.ToArray();
        }
    }

    private async Task<PublicCatalogSearchFilters?> BuildFiltersAsync(
        string? category, decimal? minimumPrice, decimal? maximumPrice, string currency,
        string[]? requestedAttributes, CancellationToken cancellationToken)
    {
        var parsed = new List<CatalogAttributeFilter>();
        foreach (var entry in requestedAttributes ?? [])
        {
            if (string.IsNullOrEmpty(entry)) return null;
            var separator = entry.IndexOf(':');
            if (separator <= 0 || separator == entry.Length - 1 ||
                entry.IndexOf(':', separator + 1) >= 0)
                return null;
            parsed.Add(new CatalogAttributeFilter(entry[..separator], entry[(separator + 1)..]));
        }

        Guid? categoryId = null;
        if (!string.IsNullOrWhiteSpace(category))
            categoryId = await attributes.FindActiveCategoryIdAsync(category, cancellationToken);
        if (!await attributes.ValidateFiltersAsync(categoryId, parsed, cancellationToken)) return null;
        return new PublicCatalogSearchFilters(categoryId, minimumPrice, maximumPrice, currency, true, parsed);
    }

    private static bool ValidCommercialFilters(
        decimal? minimumPrice, decimal? maximumPrice, string currency, string[]? requestedAttributes) =>
        minimumPrice is not <= 0 and not > 9_999_999_999.99m &&
        maximumPrice is not <= 0 and not > 9_999_999_999.99m &&
        (minimumPrice is null || maximumPrice is null || minimumPrice <= maximumPrice) &&
        currency is { Length: 3 } && currency.All(character => character is >= 'A' and <= 'Z') &&
        requestedAttributes is not { Length: > 12 };

    private BadRequestObjectResult InvalidRequest() => BadRequest(
        new ProblemDetails { Title = "Invalid FashionCLIP catalog search request.", Status = 400 });

    private BadRequestObjectResult InvalidAttributes() => BadRequest(
        new ProblemDetails { Title = "One or more attribute filters are not available for this category.", Status = 400 });

    private ObjectResult SearchUnavailable() => StatusCode(503,
        new ProblemDetails { Title = "Experimental FashionCLIP search is unavailable.", Status = 503 });
}
