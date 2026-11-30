using System.Net;
using System.Net.Mail;
using Microsoft.Extensions.Options;
using SahulatAI.Application.Features.Auth;

namespace SahulatAI.Api.Services;

public sealed class RecoverySmtpOptions
{
    public bool Enabled { get; set; }
    public string Host { get; set; } = "";
    public int Port { get; set; } = 587;
    public string Username { get; set; } = "";
    public string Password { get; set; } = "";
    public string FromAddress { get; set; } = "";
}

public sealed class RecoveryEmailSender(IOptions<RecoverySmtpOptions> configuration) : IRecoveryEmailSender
{
    private readonly RecoverySmtpOptions options = configuration.Value;
    public bool Enabled => options.Enabled;

    public async Task SendAsync(string recipient, string resetUrl, CancellationToken token)
    {
        using var client = new SmtpClient(options.Host, options.Port)
        {
            EnableSsl = true,
            UseDefaultCredentials = false,
            Credentials = new NetworkCredential(options.Username, options.Password),
        };
        using var message = new MailMessage(new MailAddress(options.FromAddress, "Sahulat"), new MailAddress(recipient))
        {
            Subject = "Reset your Sahulat password",
            Body = $"A password reset was requested for your Sahulat account.\n\nOpen this link within 30 minutes:\n{resetUrl}\n\nThis link works once. If you did not request this, ignore this email. Your password has not changed.\n\nSahulat",
            IsBodyHtml = false,
        };
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(token);
        timeout.CancelAfter(TimeSpan.FromSeconds(15));
        await client.SendMailAsync(message, timeout.Token);
    }
}
