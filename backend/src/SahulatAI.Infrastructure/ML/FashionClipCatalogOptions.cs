namespace SahulatAI.Infrastructure.ML;

public sealed class FashionClipCatalogOptions
{
    public const string SectionName = "FashionClipCatalog";

    public bool Enabled { get; init; }
    public string? BaseUrl { get; init; }
    public string? ApiToken { get; init; }
    public int PollIntervalSeconds { get; init; } = 2;
}

public sealed record FashionClipEmbeddingIdentity(string Model, string EmbeddingVersion, int Dimension);

public sealed record FashionClipEmbedding(
    string Model, string EmbeddingVersion, int Dimension, float[] Values);

public interface IFashionClipEmbeddingClient
{
    Task<FashionClipEmbeddingIdentity> GetIdentityAsync(CancellationToken cancellationToken);
    Task<FashionClipEmbedding> EmbedTextAsync(string text, CancellationToken cancellationToken);
    Task<FashionClipEmbedding> EmbedImageAsync(
        byte[] image, string mediaType, CancellationToken cancellationToken);
}
