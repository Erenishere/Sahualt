using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using SahulatAI.Application.Features.Marketplace;
using SahulatAI.Infrastructure.ML;

namespace SahulatAI.Api.Controllers;

[ApiController]
[Route("api/v1/catalog/search")]
public sealed class CatalogSearchController(ICatalogSearchService search) : ControllerBase
{
    [HttpPost("transcribe")]
    [EnableRateLimiting("public-read")]
    [RequestSizeLimit(2_100_000)]
    public async Task<IActionResult> Transcribe(
        [FromServices] IMlInferenceClient voice,
        [FromForm] IFormFile? audio, [FromForm] string language,
        CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = "no-store";
        if (audio is null || audio.Length is < 44 or > 2_000_000 ||
            audio.ContentType is not ("audio/wav" or "audio/x-wav") || language is not ("en" or "ur" or "sd" or "ps"))
            return BadRequest(new ProblemDetails { Title = "A recorded WAV and a supported language are required.", Status = 400 });
        await using var stream = audio.OpenReadStream();
        using var buffer = new MemoryStream((int)audio.Length);
        await stream.CopyToAsync(buffer, cancellationToken);
        try
        {
            var result = await voice.TranscribeAsync(buffer.ToArray(), language, cancellationToken);
            if (string.IsNullOrWhiteSpace(result.Text))
                return UnprocessableEntity(new ProblemDetails { Title = "No speech was recognized. Record again or type your search.", Status = 422 });
            return Ok(new { text = result.Text, language });
        }
        catch (MlInferenceException)
        {
            return StatusCode(503, new ProblemDetails { Title = "Voice transcription is unavailable. Retry or type your search.", Status = 503 });
        }
    }

    [HttpGet]
    [ServiceFilter(typeof(SahulatAI.Api.Services.SearchTelemetryFilter))]
    [EnableRateLimiting("public-read")]
    public async Task<IActionResult> Query([FromQuery] string? q, [FromQuery] string mode = "text",
        [FromQuery] string? category = null, [FromQuery] string? vendor = null,
        [FromQuery] int limit = 24, CancellationToken cancellationToken = default, [FromQuery] Guid? after = null,
        [FromQuery] bool voice = false)
    {
        if (q?.Length > 200 || category?.Length > 100 || vendor?.Length > 200 || limit is < 1 or > 50)
            return BadRequest(new ProblemDetails { Title = "Invalid search request.", Status = 400 });
        var normalizedMode = mode.Trim().ToLowerInvariant();
        if (normalizedMode is not ("text" or "semantic" or "hybrid" or "keyword"))
            normalizedMode = "text";
        try
        {
            Response.Headers.CacheControl = "public, max-age=15";
            return Ok(await search.SearchAsync(q, normalizedMode, category, vendor, limit, cancellationToken, after));
        }
        catch (MlInferenceException)
        {
            return StatusCode(503, new ProblemDetails { Title = "Search service is unavailable.", Status = 503 });
        }
    }

    [HttpPost("image")]
    [ServiceFilter(typeof(SahulatAI.Api.Services.SearchTelemetryFilter))]
    [EnableRateLimiting("public-read")]
    [RequestSizeLimit(22_000_000)]
    public async Task<IActionResult> Image([FromForm] IFormFile? image, [FromQuery] int limit = 24,
        CancellationToken cancellationToken = default)
    {
        if (image is null || image.Length is 0 or > 20_000_000)
            return BadRequest(new ProblemDetails { Title = "A valid image file is required.", Status = 400 });
        var mediaType = image.ContentType?.ToLowerInvariant();
        if (mediaType is not ("image/jpeg" or "image/png" or "image/webp"))
            return BadRequest(new ProblemDetails { Title = "Use JPEG, PNG, or WebP.", Status = 400 });
        await using var stream = image.OpenReadStream();
        using var memory = new MemoryStream();
        await stream.CopyToAsync(memory, cancellationToken);
        try
        {
            Response.Headers.CacheControl = "no-store";
            return Ok(await search.SearchByImageAsync(memory.ToArray(), mediaType, limit, cancellationToken));
        }
        catch (MlInferenceException)
        {
            return StatusCode(503, new ProblemDetails { Title = "Visual search is not configured.", Status = 503 });
        }
    }

    [HttpPost("voice")]
    [EnableRateLimiting("public-read")]
    public IActionResult Voice()
    {
        Response.Headers.CacheControl = "no-store";
        return StatusCode(410, new ProblemDetails { Title = "Transcribe and review your recording before searching.", Status = 410 });
    }
}
