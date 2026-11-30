using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using SahulatAI.Application.Features.Assistant;
using SahulatAI.Application.Features.Catalog;

namespace SahulatAI.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/v1/vendors/{vendorId:guid}/catalog/products/{productId:guid}")]
public sealed class VendorProductOperationsController(
    IVendorAccessReader access, IVendorProductOperations operations) : ControllerBase
{
    [HttpGet("readiness")]
    public async Task<IActionResult> Readiness(Guid vendorId, Guid productId, CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = "no-store";
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var userId)) return Forbid();
        var result = await operations.GetReadinessAsync(userId, vendorId, productId, cancellationToken);
        return result is null ? NotFound() : Ok(result);
    }

    public sealed record LifecycleRequest(string? Action);

    [HttpPut("lifecycle")]
    [EnableRateLimiting("catalog-write")]
    [RequestSizeLimit(4096)]
    public async Task<IActionResult> Lifecycle(Guid vendorId, Guid productId,
        [FromBody] LifecycleRequest? request, CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = "no-store";
        if (request?.Action is not ("pause" or "restore" or "archive")) return BadRequest();
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var userId)) return Forbid();
        if (!await access.HasActiveMembershipAsync(userId, vendorId, cancellationToken)) return NotFound();
        if (!await access.CanPublishCatalogAsync(userId, vendorId, cancellationToken)) return Forbid();
        try
        {
            return await operations.TransitionAsync(userId, vendorId, productId, request.Action, cancellationToken)
                ? NoContent() : Conflict(new ProblemDetails { Title = "Product state changed. Refresh and retry.", Status = 409 });
        }
        catch (CatalogWriteUnavailableException)
        {
            return StatusCode(503, new ProblemDetails { Title = "Catalog editing is unavailable.", Status = 503 });
        }
    }
}
