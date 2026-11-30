using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using SahulatAI.Application.Features.Marketplace;

namespace SahulatAI.Api.Controllers;

[ApiController]
[EnableRateLimiting("public-read")]
public sealed class PublicReviewsController(IPublicReviewReader reviews) : ControllerBase
{
    [HttpGet("api/v1/catalog/products/{productId:guid}/reviews")]
    public Task<IActionResult> Product(Guid productId, [FromQuery] int? rating, [FromQuery] Guid? after,
        [FromQuery] string sort = "newest", [FromQuery] int limit = 12, CancellationToken token = default) =>
        ReadAsync(productId, null, rating, after, sort, limit, token);

    [HttpGet("api/v1/stores/{slug}/reviews")]
    public Task<IActionResult> Store(string slug, [FromQuery] int? rating, [FromQuery] Guid? after,
        [FromQuery] string sort = "newest", [FromQuery] int limit = 12, CancellationToken token = default) =>
        StoreRules.ValidSlug(slug) ? ReadAsync(null, slug, rating, after, sort, limit, token)
            : Task.FromResult<IActionResult>(NotFound());

    private async Task<IActionResult> ReadAsync(Guid? productId, string? slug, int? rating, Guid? after,
        string sort, int limit, CancellationToken token)
    {
        Response.Headers.CacheControl = "no-store";
        if (rating is < 1 or > 5 || limit is < 1 or > 30 || sort is not ("newest" or "highest" or "lowest"))
            return BadRequest(new ProblemDetails { Title = "Invalid review filters.", Status = 400 });
        var page = await reviews.GetAsync(productId, slug, rating, sort, after, limit, token);
        return page is null ? NotFound() : Ok(page);
    }
}
