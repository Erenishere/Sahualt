using System.Net.Mail;
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.WebUtilities;
using Npgsql;
using SahulatAI.Application.Features.Auth;

namespace SahulatAI.Api.Controllers;

[ApiController, Route("api/v1/auth")]
public sealed class PasswordRecoveryController(IPasswordRecoveryStore recovery, IRecoveryEmailSender mail,
    IConfiguration configuration, ILogger<PasswordRecoveryController> logger) : ControllerBase
{
    public sealed record ForgotRequest(string? Email);
    public sealed record ResetRequest(string? Token, string? Password);

    [HttpGet("recovery-options")]
    public IActionResult Options()
    {
        Response.Headers.CacheControl = "no-store";
        return Ok(new { passwordRecoveryAvailable = mail.Enabled });
    }

    [HttpPost("forgot-password"), EnableRateLimiting("password-recovery"), RequestSizeLimit(4096)]
    public async Task<IActionResult> Forgot([FromBody] ForgotRequest request, CancellationToken token)
    {
        Response.Headers.CacheControl = "no-store";
        if (!mail.Enabled) return Unavailable();
        var email = request.Email?.Trim();
        if (email is not { Length: > 0 and <= 254 } || email.Any(c => c > 127 || char.IsControl(c)) ||
            !MailAddress.TryCreate(email, out var parsed) || !string.Equals(email, parsed.Address, StringComparison.OrdinalIgnoreCase))
            return BadRequest(new ProblemDetails { Title = "Enter a valid email address.", Status = 400 });
        // Both known and unknown accounts perform the same bounded response delay.
        var started = System.Diagnostics.Stopwatch.StartNew();
        try
        {
            var resetToken = WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(32));
            var hash = SHA256.HashData(Encoding.UTF8.GetBytes(resetToken));
            var recipient = await recovery.IssueAsync(email, hash, token);
            if (recipient is not null)
            {
                try
                {
                    var origin = configuration["Frontend:Origin"]!;
                    await mail.SendAsync(recipient, origin.TrimEnd('/') + "/reset-password#token=" + resetToken, token);
                }
                catch (Exception error) when (error is SmtpException or OperationCanceledException or System.IO.IOException)
                {
                    await recovery.RevokeAsync(hash, CancellationToken.None);
                    logger.LogWarning("Password recovery delivery failed ({Kind}).", error.GetType().Name);
                }
            }
            // A fixed minimum masks ordinary lookup/SMTP latency without holding a database lock.
            var remaining = TimeSpan.FromSeconds(2) - started.Elapsed;
            if (remaining > TimeSpan.Zero) await Task.Delay(remaining, token);
            return Accepted(new { message = "If this email belongs to an eligible account, you will receive a reset link. Check your inbox and spam folder." });
        }
        catch (PostgresException error) when (error.SqlState is "42883" or "42P01" or "42501") { return Unavailable(); }
    }

    [HttpPost("reset-password"), EnableRateLimiting("password-reset"), RequestSizeLimit(4096)]
    public async Task<IActionResult> Reset([FromBody] ResetRequest request, CancellationToken token)
    {
        Response.Headers.CacheControl = "no-store";
        if (request.Token is not { Length: 43 } || request.Token.Any(c => !char.IsAsciiLetterOrDigit(c) && c is not '-' and not '_') ||
            request.Password is not { Length: >= 12 and <= 128 })
            return BadRequest(new ProblemDetails { Title = "Use a valid reset link and a password of 12–128 characters.", Status = 400 });
        try
        {
            if (!await recovery.CompleteAsync(SHA256.HashData(Encoding.UTF8.GetBytes(request.Token)), request.Password, token))
                return BadRequest(new ProblemDetails { Title = "This reset link is invalid, expired or already used. Request a new link.", Status = 400 });
            await HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
            return Ok(new { message = "Password updated. Sign in with your new password." });
        }
        catch (PostgresException error) when (error.SqlState is "42883" or "42P01" or "42501") { return Unavailable(); }
    }

    private ObjectResult Unavailable() => StatusCode(503, new ProblemDetails { Title = "Password recovery is currently unavailable. Please try again later.", Status = 503 });
}
