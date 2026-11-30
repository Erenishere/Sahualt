using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Options;

namespace SahulatAI.Infrastructure.ML;

public sealed class FashionClipEmbeddingClient(
    HttpClient httpClient,
    IOptions<FashionClipCatalogOptions> options) : IFashionClipEmbeddingClient
{
    private const int MaxResponseBytes = 64 * 1024;
    private const int Dimension = 512;
    private readonly FashionClipCatalogOptions _options = options.Value;
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public async Task<FashionClipEmbeddingIdentity> GetIdentityAsync(CancellationToken cancellationToken)
    {
        using var request = CreateRequest(HttpMethod.Get, "/api/v1/fashionclip/identity");
        var body = await SendAndReadAsync(request, cancellationToken);
        try
        {
            using var json = JsonDocument.Parse(body);
            var root = json.RootElement;
            var identity = new FashionClipEmbeddingIdentity(
                ReadString(root, "model"), ReadString(root, "embedding_version"),
                root.GetProperty("dimension").GetInt32());
            ValidateIdentity(identity);
            return identity;
        }
        catch (Exception error) when (error is JsonException or InvalidOperationException or KeyNotFoundException)
        {
            throw new MlInferenceException("FashionCLIP embedding service returned an invalid identity.");
        }
    }

    public async Task<FashionClipEmbedding> EmbedTextAsync(string text, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(text) || text.Length > 500)
            throw new ArgumentException("Text must contain 1 to 500 characters.", nameof(text));
        using var request = CreateRequest(HttpMethod.Post, "/api/v1/fashionclip/embeddings/text");
        request.Content = new StringContent(
            JsonSerializer.Serialize(new { text }, JsonOptions), Encoding.UTF8, "application/json");
        return ParseEmbedding(await SendAndReadAsync(request, cancellationToken));
    }

    public async Task<FashionClipEmbedding> EmbedImageAsync(
        byte[] image, string mediaType, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(image);
        if (image.Length is 0 or > 5 * 1024 * 1024 ||
            mediaType is not ("image/jpeg" or "image/png" or "image/webp"))
            throw new ArgumentException("Image bytes or media type are invalid.", nameof(image));
        using var request = CreateRequest(HttpMethod.Post, "/api/v1/fashionclip/embeddings/image");
        var content = new ByteArrayContent(image);
        content.Headers.ContentType = new MediaTypeHeaderValue(mediaType);
        request.Content = content;
        return ParseEmbedding(await SendAndReadAsync(request, cancellationToken));
    }

    private HttpRequestMessage CreateRequest(HttpMethod method, string relativePath)
    {
        if (!Uri.TryCreate(_options.BaseUrl, UriKind.Absolute, out var baseUri) ||
            baseUri.Scheme is not ("http" or "https") ||
            !string.IsNullOrEmpty(baseUri.UserInfo) || !string.IsNullOrEmpty(baseUri.Query) ||
            !string.IsNullOrEmpty(baseUri.Fragment) || string.IsNullOrWhiteSpace(_options.ApiToken))
            throw new MlInferenceException("FashionCLIP embedding service is not configured.");
        var baseAddress = baseUri.AbsoluteUri.EndsWith('/') ? baseUri : new Uri(baseUri.AbsoluteUri + "/");
        var request = new HttpRequestMessage(method, new Uri(baseAddress, relativePath.TrimStart('/')));
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _options.ApiToken);
        return request;
    }

    private async Task<byte[]> SendAndReadAsync(
        HttpRequestMessage request, CancellationToken cancellationToken)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        if (httpClient.Timeout != Timeout.InfiniteTimeSpan)
            timeout.CancelAfter(httpClient.Timeout);
        try
        {
            using var response = await httpClient.SendAsync(
                request, HttpCompletionOption.ResponseHeadersRead, timeout.Token);
            if (!response.IsSuccessStatusCode)
                throw new MlInferenceException("FashionCLIP embedding service is unavailable.");
            return await ReadBodyAsync(response, timeout.Token);
        }
        catch (Exception error) when (error is HttpRequestException or IOException)
        {
            throw new MlInferenceException("FashionCLIP embedding service is unavailable.");
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            throw new MlInferenceException("FashionCLIP embedding service timed out.");
        }
    }

    private static async Task<byte[]> ReadBodyAsync(
        HttpResponseMessage response, CancellationToken cancellationToken)
    {
        if (response.Content.Headers.ContentLength is > MaxResponseBytes)
            throw new MlInferenceException("FashionCLIP embedding response is too large.");
        await using var source = await response.Content.ReadAsStreamAsync(cancellationToken);
        using var output = new MemoryStream();
        var buffer = new byte[8192];
        int count;
        while ((count = await source.ReadAsync(buffer, cancellationToken)) > 0)
        {
            if (output.Length + count > MaxResponseBytes)
                throw new MlInferenceException("FashionCLIP embedding response is too large.");
            await output.WriteAsync(buffer.AsMemory(0, count), cancellationToken);
        }
        return output.ToArray();
    }

    private static FashionClipEmbedding ParseEmbedding(byte[] bytes)
    {
        try
        {
            using var json = JsonDocument.Parse(bytes);
            var root = json.RootElement;
            var identity = new FashionClipEmbeddingIdentity(
                ReadString(root, "model"), ReadString(root, "embedding_version"),
                root.GetProperty("dimension").GetInt32());
            ValidateIdentity(identity);
            var source = root.GetProperty("embedding");
            if (source.ValueKind != JsonValueKind.Array || source.GetArrayLength() != Dimension)
                throw new MlInferenceException("FashionCLIP embedding has an invalid dimension.");
            var values = source.EnumerateArray().Select(value => value.GetSingle()).ToArray();
            if (values.Any(value => !float.IsFinite(value)))
                throw new MlInferenceException("FashionCLIP embedding contains an invalid value.");
            var norm = Math.Sqrt(values.Sum(value => (double)value * value));
            if (!double.IsFinite(norm) || Math.Abs(norm - 1d) > 0.01d)
                throw new MlInferenceException("FashionCLIP embedding is not normalized.");
            return new FashionClipEmbedding(identity.Model, identity.EmbeddingVersion, identity.Dimension, values);
        }
        catch (MlInferenceException)
        {
            throw;
        }
        catch (Exception error) when (error is JsonException or InvalidOperationException or KeyNotFoundException or FormatException)
        {
            throw new MlInferenceException("FashionCLIP embedding service returned an invalid vector.");
        }
    }

    private static void ValidateIdentity(FashionClipEmbeddingIdentity identity)
    {
        if (identity.Model != "fashionclip" || identity.Dimension != Dimension ||
            string.IsNullOrWhiteSpace(identity.EmbeddingVersion) || identity.EmbeddingVersion.Length > 200)
            throw new MlInferenceException("FashionCLIP embedding service identity mismatch.");
    }

    private static string ReadString(JsonElement root, string property) =>
        root.GetProperty(property).GetString() is { Length: > 0 } value
            ? value
            : throw new JsonException("Missing embedding identity field.");
}
