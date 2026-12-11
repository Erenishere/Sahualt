using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using SahulatAI.Application.Features.Catalog;
using SahulatAI.Application.Features.Marketplace;

namespace SahulatAI.Api.Controllers;

[ApiController]
[Route("api/v1/catalog/products")]
public sealed class MarketplaceController(
    IPublicCatalogReader catalog,
    ICatalogAttributeService attributeService) : ControllerBase
{
    [HttpGet]
    [ServiceFilter(typeof(SahulatAI.Api.Services.SearchTelemetryFilter))]
    [EnableRateLimiting("public-read")]
    public async Task<IActionResult> Search([FromQuery] string? query, [FromQuery] string? category,
        [FromQuery] string? vendor, [FromQuery] Guid? after, [FromQuery] int limit = 24,
        [FromQuery] decimal? minPrice = null, [FromQuery] decimal? maxPrice = null,
        [FromQuery] string currency = "PKR", [FromQuery] bool inStock = false,
        [FromQuery(Name = "attribute")] string[]? attributes = null,
        CancellationToken cancellationToken = default,
        [FromQuery] string sort = "relevance", [FromQuery] bool voice = false)
    {
        if (query?.Length > 200 || category?.Length > 100 || vendor?.Length > 200 || limit is < 1 or > 50 ||
            minPrice is <= 0 or > 9_999_999_999.99m || maxPrice is <= 0 or > 9_999_999_999.99m ||
            minPrice is not null && maxPrice is not null && minPrice > maxPrice ||
            string.IsNullOrEmpty(currency) || currency.Length != 3 ||
            currency.Any(character => character is < 'A' or > 'Z') ||
            attributes is { Length: > 12 } || sort is not ("relevance" or "price_asc" or "price_desc" or "newest"))
            return BadRequest(new ProblemDetails { Title = "Invalid catalog search.", Status = 400 });
        var parsedAttributes = new List<CatalogAttributeFilter>();
        foreach (var entry in attributes ?? [])
        {
            if (string.IsNullOrEmpty(entry))
                return BadRequest(new ProblemDetails { Title = "Attribute filters must use key:value format.", Status = 400 });
            var separator = entry.IndexOf(':');
            if (separator <= 0 || separator == entry.Length - 1 ||
                entry.IndexOf(':', separator + 1) >= 0)
                return BadRequest(new ProblemDetails { Title = "Attribute filters must use key:value format.", Status = 400 });
            parsedAttributes.Add(new CatalogAttributeFilter(
                entry[..separator], entry[(separator + 1)..]));
        }

        Guid? categoryId = null;
        if (!string.IsNullOrWhiteSpace(category))
            categoryId = await attributeService.FindActiveCategoryIdAsync(category, cancellationToken);
        if (!await attributeService.ValidateFiltersAsync(categoryId, parsedAttributes, cancellationToken))
            return BadRequest(new ProblemDetails
                { Title = "One or more attribute filters are not available for this category.", Status = 400 });

        var filters = new PublicCatalogSearchFilters(
            categoryId, minPrice, maxPrice, currency, true, parsedAttributes, sort);
        Response.Headers.CacheControl = "public, max-age=30";
        return Ok(await catalog.SearchAsync(
            query, category, vendor, after, limit, filters, cancellationToken));
    }

    [HttpGet("{productId:guid}")]
    [EnableRateLimiting("public-read")]
    public async Task<IActionResult> Get(Guid productId, [FromQuery] Guid? listingId,
        CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = "public, max-age=30";
        var product = await catalog.GetAsync(productId, listingId, cancellationToken);
        if (product is not null) return Ok(product);
        if (await catalog.WasArchivedAfterPublicationAsync(productId, cancellationToken))
            return StatusCode(410, new ProblemDetails { Title = "Product is no longer available.", Status = 410 });
        return NotFound(new ProblemDetails { Title = "Product not found.", Status = 404 });
    }

    [HttpGet("{productId:guid}/images/{imageId:guid}")]
    [EnableRateLimiting("public-read")]
    public async Task<IActionResult> Image(Guid productId, Guid imageId,
        CancellationToken cancellationToken)
    {
        var image = await catalog.GetImageAsync(productId, imageId, cancellationToken);
        if (image is null) return NotFound();
        Response.Headers.CacheControl = "public, max-age=300";
        Response.Headers["X-Content-Type-Options"] = "nosniff";
        return File(image.Bytes, image.MimeType);
    }
}
