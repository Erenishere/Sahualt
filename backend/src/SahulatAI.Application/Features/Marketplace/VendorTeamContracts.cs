namespace SahulatAI.Application.Features.Marketplace;

public sealed record VendorTeamMember(Guid UserId, string DisplayName, string Role, string Status);
public sealed record VendorInvitation(Guid VendorId, string DisplayName, string Role, DateTimeOffset ExpiresAt);
public interface IVendorTeamStore
{
    Task<IReadOnlyList<VendorTeamMember>?> GetAsync(Guid actorId, Guid vendorId, CancellationToken cancellationToken);
    Task<bool> InviteAsync(Guid actorId, Guid vendorId, string email, string role, CancellationToken cancellationToken);
    Task<bool> UpdateAsync(Guid actorId, Guid vendorId, Guid memberId, string role, bool revoke, CancellationToken cancellationToken);
    Task<IReadOnlyList<VendorInvitation>> InvitationsAsync(Guid userId, CancellationToken cancellationToken);
    Task<bool> RespondAsync(Guid userId, Guid vendorId, bool accept, CancellationToken cancellationToken);
}
public static class VendorTeamRules
{
    public static bool AssignableRole(string? role) => role is "manager" or "staff" or "viewer";
}
