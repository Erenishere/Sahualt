using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using SahulatAI.Api.Services;

namespace SahulatAI.Api.Controllers;

public sealed record SearchClickRequest(Guid SearchId, Guid ProductId);

[ApiController]
[Route("api/v1/catalog/search/click")]
public sealed class SearchTelemetryController(SearchTelemetry telemetry) : ControllerBase
{
    [HttpPost]
    [EnableRateLimiting("public-read")]
    public async Task<IActionResult> Click([FromBody] SearchClickRequest? request, CancellationToken cancellationToken)
    {
        if (request is null || request.SearchId == Guid.Empty || request.ProductId == Guid.Empty)
            return BadRequest(new ProblemDetails { Title = "Invalid search click.", Status = 400 });
        await telemetry.RecordClickAsync(request.SearchId, request.ProductId, cancellationToken);
        return NoContent();
    }
}
