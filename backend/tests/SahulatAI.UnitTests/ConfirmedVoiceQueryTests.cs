using Microsoft.AspNetCore.DataProtection;
using SahulatAI.Application.Features.Marketplace;
using SahulatAI.Infrastructure.ML;
using SahulatAI.Infrastructure.Persistence;

namespace SahulatAI.UnitTests;

public sealed class ConfirmedVoiceQueryTests
{
    [Fact]
    public async Task CorrectedQueryContainsNoTraceOfRawTranscript()
    {
        var probe = new EmbeddingProbe();
        var search = new PostgresFashionClipCatalogSearchService(null!, probe, new EphemeralDataProtectionProvider());
        // Stop at the inference boundary so no database or real model is needed.
        await Assert.ThrowsAsync<ProbeComplete>(() => search.SearchMultimodalAsync(
            "cotton blue kurta", null, null, true,
            "ur", null, null, 24, Filters, default));
        Assert.Equal("cotton blue kurta", probe.Query);
        Assert.DoesNotContain("red dress", probe.Query);
    }

    [Fact]
    public async Task RecordingWithoutReviewedTextNeverRunsRetrieval()
    {
        var probe = new EmbeddingProbe();
        var search = new PostgresFashionClipCatalogSearchService(null!, probe, new EphemeralDataProtectionProvider());
        await Assert.ThrowsAsync<ArgumentException>(() => search.SearchMultimodalAsync(
            " ", [1], "image/png", true, "ps", null, null, 24, Filters, default));
        Assert.Null(probe.Query);
    }

    private static readonly PublicCatalogSearchFilters Filters = new(null, null, null, "PKR", true, []);
    private sealed class ProbeComplete : Exception { }
    private sealed class EmbeddingProbe : IFashionClipEmbeddingClient
    {
        public string? Query { get; private set; }
        public Task<FashionClipEmbedding> EmbedTextAsync(string text, CancellationToken cancellationToken)
        {
            Query = text;
            throw new ProbeComplete();
        }
        public Task<FashionClipEmbeddingIdentity> GetIdentityAsync(CancellationToken cancellationToken) => throw new NotSupportedException();
        public Task<FashionClipEmbedding> EmbedImageAsync(byte[] image, string mediaType, CancellationToken cancellationToken) => throw new NotSupportedException();
    }
}
