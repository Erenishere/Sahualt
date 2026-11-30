namespace SahulatAI.Application.Features.Auth;

public sealed record AuthenticatedUser(Guid UserId, string CredentialStamp);

public interface IUserAuthenticator
{
    Task<AuthenticatedUser?> AuthenticateAsync(string email, string password, CancellationToken cancellationToken);
    Task<bool> ValidateSessionAsync(Guid userId, string stamp, CancellationToken cancellationToken);
}
