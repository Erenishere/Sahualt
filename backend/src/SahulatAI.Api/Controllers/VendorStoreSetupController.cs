using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SahulatAI.Application.Features.Marketplace;

namespace SahulatAI.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/v1/vendors/{vendorId:guid}/setup")]
public sealed class VendorStoreSetupController(IVendorStoreSetupReader setup) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> Get(Guid vendorId, CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = "no-store";
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var userId)) return Forbid();
        var state = await setup.GetAsync(userId, vendorId, cancellationToken);
        return state is null ? NotFound() : Ok(state);
    }
}
