using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using SahulatAI.Application.Features.Catalog;

namespace SahulatAI.Api.Controllers;

[ApiController]
[Route("api/v1/catalog")]
public sealed class CatalogAttributesController(ICatalogAttributeService attributes) : ControllerBase
{
    [HttpGet("categories")]
    [EnableRateLimiting("public-read")]
    public async Task<ActionResult<IReadOnlyList<PublicCatalogCategory>>> GetCategories(
        CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = "public, max-age=300";
        return Ok(await attributes.GetPublicCategoriesAsync(cancellationToken));
    }

    [HttpGet("categories/{categoryId:guid}/attributes")]
    [EnableRateLimiting("public-read")]
    public async Task<ActionResult<IReadOnlyList<CatalogAttributeDefinition>>> GetCategoryAttributes(
        Guid categoryId, CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = "public, max-age=300";
        var categories = await attributes.GetPublicCategoriesAsync(cancellationToken);
        if (!categories.Any(category => category.CategoryId == categoryId)) return NotFound();
        return Ok(await attributes.GetCategorySchemaAsync(categoryId, cancellationToken));
    }
}
