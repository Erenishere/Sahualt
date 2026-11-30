namespace SahulatAI.Application.Features.Auth;

public interface IPasswordRecoveryStore
{
    Task<string?> IssueAsync(string email, byte[] tokenHash, CancellationToken token);
    Task<bool> CompleteAsync(byte[] tokenHash, string password, CancellationToken token);
    Task RevokeAsync(byte[] tokenHash, CancellationToken token);
}

public interface IRecoveryEmailSender
{
    bool Enabled { get; }
    Task SendAsync(string recipient, string resetUrl, CancellationToken token);
}
