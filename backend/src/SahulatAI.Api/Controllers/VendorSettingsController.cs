using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using SahulatAI.Application.Features.Marketplace;
using SahulatAI.Application.Features.Assistant;

namespace SahulatAI.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/v1/vendors/{vendorId:guid}/settings")]
public sealed class VendorSettingsController(IVendorSettingsStore settings, IVendorAccessReader access) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> Get(Guid vendorId, CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = "no-store";
        if (!TryUserId(out var userId)) return Forbid();
        try
        {
            var profile = await settings.GetAsync(userId, vendorId, cancellationToken);
            return profile is null ? NotFound() : Ok(profile);
        }
        catch (CommerceUnavailableException) { return Unavailable(); }
    }

    [HttpPut]
    [EnableRateLimiting("commerce-write")]
    [RequestSizeLimit(65_536)]
    public async Task<IActionResult> Update(Guid vendorId, [FromBody] UpdateVendorStoreProfile? request,
        CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = "no-store";
        if (!TryUserId(out var userId)) return Forbid();
        if (!await access.HasActiveMembershipAsync(userId, vendorId, cancellationToken)) return NotFound();
        if (!await access.CanPublishCatalogAsync(userId, vendorId, cancellationToken)) return Forbid();
        if (request is null || string.IsNullOrWhiteSpace(request.DisplayName) ||
            request.DisplayName.Trim().Length > 200 || request.DisplayName.Any(char.IsControl) ||
            (request.Description is not null && (string.IsNullOrWhiteSpace(request.Description) ||
                request.Description.Trim().Length > 2000 || request.Description.Any(char.IsControl))))
            return BadRequest(new ProblemDetails { Title = "A valid store name and optional description are required.", Status = 400 });
        var details = request.Details;
        if (details is not null && (!ValidText(details.City, 100) || !ValidText(details.Policies, 2000, multiline: true) ||
            !ValidImageUrl(details.LogoUrl) || !ValidImageUrl(details.BannerUrl)))
            return BadRequest(new ProblemDetails { Title = "Use a valid city, policies and HTTPS image URLs.", Status = 400 });
        try
        {
            var result = await settings.UpdateAsync(userId, vendorId,
                new UpdateVendorStoreProfile(request.DisplayName.Trim(),
                    string.IsNullOrWhiteSpace(request.Description) ? null : request.Description.Trim(),
                    request.AllowCustomerOffers, details is null ? null : new StorefrontDetails(
                        Clean(details.City), Clean(details.LogoUrl), Clean(details.BannerUrl), Clean(details.Policies))),
                cancellationToken);
            return result == CommerceWriteResult.Updated ? NoContent() : NotFound();
        }
        catch (CommerceUnavailableException) { return Unavailable(); }
    }

    private static string? Clean(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    private static bool ValidText(string? value, int maximum, bool multiline = false) =>
        value is null || value.Trim().Length <= maximum && !value.Any(c =>
            char.IsControl(c) && !(multiline && (c is '\r' or '\n')));

    private static bool ValidImageUrl(string? input) => Clean(input) is not { } value ||
        value.Length <= 2048 && value.StartsWith("https://", StringComparison.Ordinal) &&
        !value.Any(c => char.IsWhiteSpace(c) || char.IsControl(c) || c == '\\') &&
        Uri.TryCreate(value, UriKind.Absolute, out var uri) && uri.Scheme == Uri.UriSchemeHttps &&
        uri.UserInfo.Length == 0 && uri.HostNameType == UriHostNameType.Dns && uri.Host.Contains('.');

    private bool TryUserId(out Guid userId) => Guid.TryParse(User.FindFirst(ClaimTypes.NameIdentifier)?.Value, out userId);
    private ObjectResult Unavailable() => StatusCode(503,
        new ProblemDetails { Title = "Vendor settings are not configured.", Status = 503 });
}
