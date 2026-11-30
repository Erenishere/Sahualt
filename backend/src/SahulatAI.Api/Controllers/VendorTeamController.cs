using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using SahulatAI.Application.Features.Marketplace;

namespace SahulatAI.Api.Controllers;

[ApiController]
[Authorize]
public sealed class VendorTeamController(IVendorTeamStore teams) : ControllerBase
{
    public sealed record InviteRequest(string? Email, string? Role);
    public sealed record MemberRequest(string? Role, bool Revoke);
    public sealed record ResponseRequest(bool Accept);

    [HttpGet("api/v1/vendors/{vendorId:guid}/team")]
    public Task<IActionResult> Team(Guid vendorId, CancellationToken ct) => Invoke(async user =>
        await teams.GetAsync(user, vendorId, ct) is { } members ? Ok(members) : NotFound());

    [HttpPost("api/v1/vendors/{vendorId:guid}/team/invitations")]
    [EnableRateLimiting("catalog-write")]
    [RequestSizeLimit(4096)]
    public Task<IActionResult> Invite(Guid vendorId, InviteRequest? request, CancellationToken ct)
    {
        if (!VendorTeamRules.AssignableRole(request?.Role) || request?.Email is not { Length: > 0 and <= 254 } ||
            !System.Net.Mail.MailAddress.TryCreate(request.Email, out var parsed) || parsed.Address != request.Email.Trim())
            return Task.FromResult<IActionResult>(BadRequest());
        return Invoke(async user => await teams.InviteAsync(user, vendorId, request.Email, request.Role!, ct) ? Accepted() : NotFound());
    }

    [HttpPut("api/v1/vendors/{vendorId:guid}/team/{memberId:guid}")]
    [EnableRateLimiting("catalog-write")]
    [RequestSizeLimit(4096)]
    public Task<IActionResult> Update(Guid vendorId, Guid memberId, MemberRequest? request, CancellationToken ct)
    {
        if (!VendorTeamRules.AssignableRole(request?.Role)) return Task.FromResult<IActionResult>(BadRequest());
        return Invoke(async user => await teams.UpdateAsync(user, vendorId, memberId, request!.Role!, request.Revoke, ct)
            ? NoContent() : NotFound());
    }

    [HttpGet("api/v1/vendor-invitations")]
    public Task<IActionResult> Invitations(CancellationToken ct) => Invoke(async user => Ok(await teams.InvitationsAsync(user, ct)));

    [HttpPost("api/v1/vendor-invitations/{vendorId:guid}/response")]
    [EnableRateLimiting("catalog-write")]
    [RequestSizeLimit(4096)]
    public Task<IActionResult> Respond(Guid vendorId, ResponseRequest request, CancellationToken ct) =>
        Invoke(async user => await teams.RespondAsync(user, vendorId, request.Accept, ct) ? NoContent() : NotFound());

    private async Task<IActionResult> Invoke(Func<Guid, Task<IActionResult>> work)
    {
        Response.Headers.CacheControl = "no-store";
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var userId)) return Forbid();
        try { return await work(userId); }
        catch (CommerceUnavailableException)
        { return StatusCode(503, new ProblemDetails { Title = "Team management is unavailable.", Status = 503 }); }
    }
}
