using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.DataProtection;
using SahulatAI.Application.Features.Marketplace;
using SahulatAI.Infrastructure.ML;

namespace SahulatAI.Infrastructure.Persistence;

internal sealed record FashionClipSearchScope(
    string? Category, string? VendorSlug, int Limit, PublicCatalogSearchFilters Filters,
    string[] Modalities, string? Language = null);

internal sealed record FashionClipSearchCursor(
    FashionClipEmbedding Embedding, FashionClipSearchScope Scope, string Revision,
    double Similarity, Guid ProductId);

internal sealed class FashionClipSearchCursorProtector(IDataProtectionProvider provider)
{
    public const int MaxLength = 16_384;
    public static readonly TimeSpan Lifetime = TimeSpan.FromMinutes(10);

    private readonly ITimeLimitedDataProtector protector = provider
        .CreateProtector("SahulatAI.ExperimentalFashionClip.SearchCursor.v1")
        .ToTimeLimitedDataProtector();

    public string Protect(FashionClipSearchCursor value, DateTimeOffset expiresAt) =>
        protector.Protect(JsonSerializer.Serialize(value), expiresAt);

    public (FashionClipSearchCursor Cursor, DateTimeOffset ExpiresAt) Unprotect(string value)
    {
        if (string.IsNullOrWhiteSpace(value) || value.Length > MaxLength) throw new FashionClipCursorException();
        try
        {
            var payload = protector.Unprotect(value, out var expiresAt);
            var cursor = JsonSerializer.Deserialize<FashionClipSearchCursor>(payload) ?? throw new FashionClipCursorException();
            return (cursor, expiresAt);
        }
        catch (Exception error) when (error is CryptographicException or FormatException or JsonException)
        {
            throw new FashionClipCursorException();
        }
    }
}
