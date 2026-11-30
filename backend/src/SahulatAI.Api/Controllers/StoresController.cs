using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using SahulatAI.Application.Features.Marketplace;

namespace SahulatAI.Api.Controllers;

[ApiController]
[Route("api/v1/stores")]
public sealed class StoresController(IPublicStoreReader stores) : ControllerBase
{
    [HttpGet("{slug}")]
    [EnableRateLimiting("public-read")]
    public async Task<IActionResult> Get(string slug, CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = "no-store";
        var store = await stores.GetAsync(slug, cancellationToken);
        return store is null ? NotFound() : Ok(store);
    }
}
