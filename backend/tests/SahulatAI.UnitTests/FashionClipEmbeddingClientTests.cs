using System.Net;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Options;
using SahulatAI.Infrastructure.ML;

namespace SahulatAI.UnitTests;

public sealed class FashionClipEmbeddingClientTests
{
    private const string Version = "fashionclip-test-v1";
    private const string Token = "test-token-with-32-characters-minimum";

    [Fact]
    public async Task TextEmbeddingSendsPrivateRequestAndValidatesNormalizedIdentity()
    {
        HttpRequestMessage? captured = null;
        string? capturedBody = null;
        var handler = new StubHandler(async (request, _) =>
        {
            captured = request;
            capturedBody = await request.Content!.ReadAsStringAsync();
            return JsonResponse(EmbeddingJson());
        });
        using var httpClient = new HttpClient(handler);
        var client = CreateClient(httpClient);

        var result = await client.EmbedTextAsync("black kurta", CancellationToken.None);

        Assert.Equal("POST", captured!.Method.Method);
        Assert.Equal("/api/v1/fashionclip/embeddings/text", captured.RequestUri!.AbsolutePath);
        Assert.Equal("Bearer", captured.Headers.Authorization!.Scheme);
        Assert.Equal(Token, captured.Headers.Authorization.Parameter);
        Assert.Contains("black kurta", capturedBody);
        Assert.Equal("fashionclip", result.Model);
        Assert.Equal(Version, result.EmbeddingVersion);
        Assert.Equal(512, result.Values.Length);
        Assert.Equal(1f, result.Values[0]);
    }

    [Fact]
    public async Task IdentityAndImageEmbeddingUsePinnedDimensionAndContentType()
    {
        HttpRequestMessage? captured = null;
        string? capturedMediaType = null;
        var handler = new StubHandler((request, _) =>
        {
            captured = request;
            capturedMediaType = request.Content?.Headers.ContentType?.MediaType;
            return Task.FromResult(JsonResponse(EmbeddingJson()));
        });
        using var httpClient = new HttpClient(handler);
        var client = CreateClient(httpClient);

        var identity = await client.GetIdentityAsync(CancellationToken.None);
        var result = await client.EmbedImageAsync([1, 2, 3], "image/png", CancellationToken.None);

        Assert.Equal(Version, identity.EmbeddingVersion);
        Assert.Equal(512, identity.Dimension);
        Assert.Equal("/api/v1/fashionclip/embeddings/image", captured!.RequestUri!.AbsolutePath);
        Assert.Equal("image/png", capturedMediaType);
        Assert.Equal(Version, result.EmbeddingVersion);
    }

    [Fact]
    public async Task InvalidEmbeddingShapeAndIdentityAreRejected()
    {
        using var dimensionHttp = new HttpClient(new StubHandler((_, _) =>
            Task.FromResult(JsonResponse(EmbeddingJson(dimension: 511)))));
        var wrongDimension = CreateClient(dimensionHttp);
        await Assert.ThrowsAsync<MlInferenceException>(() =>
            wrongDimension.EmbedTextAsync("query", CancellationToken.None));

        using var modelHttp = new HttpClient(new StubHandler((_, _) =>
            Task.FromResult(JsonResponse(EmbeddingJson(model: "openclip")))));
        var wrongModel = CreateClient(modelHttp);
        await Assert.ThrowsAsync<MlInferenceException>(() =>
            wrongModel.EmbedTextAsync("query", CancellationToken.None));
    }

    [Fact]
    public async Task FailedServiceResponsesDoNotSurfaceUpstreamDetails()
    {
        using var httpClient = new HttpClient(new StubHandler((_, _) => Task.FromResult(
            new HttpResponseMessage(HttpStatusCode.InternalServerError)
            { Content = new StringContent("private service diagnostic") })));
        var client = CreateClient(httpClient);

        var error = await Assert.ThrowsAsync<MlInferenceException>(() =>
            client.EmbedTextAsync("query", CancellationToken.None));

        Assert.DoesNotContain("private", error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task ResponseBodyTimeoutIsReportedAsInferenceFailure()
    {
        using var httpClient = new HttpClient(new StubHandler((_, _) => Task.FromResult(
            new HttpResponseMessage(HttpStatusCode.OK) { Content = new StreamContent(new BlockingStream()) })))
        { Timeout = TimeSpan.FromMilliseconds(100) };

        var error = await Assert.ThrowsAsync<MlInferenceException>(() =>
            CreateClient(httpClient).EmbedTextAsync("query", CancellationToken.None));

        Assert.Contains("timed out", error.Message);
    }

    [Fact]
    public async Task CallerCancellationIsPreservedWhileReadingResponse()
    {
        using var httpClient = new HttpClient(new StubHandler((_, _) => Task.FromResult(
            new HttpResponseMessage(HttpStatusCode.OK) { Content = new StreamContent(new BlockingStream()) })));
        using var cancellation = new CancellationTokenSource(TimeSpan.FromMilliseconds(100));

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() =>
            CreateClient(httpClient).EmbedTextAsync("query", cancellation.Token));
    }

    internal sealed class BlockingStream : Stream
    {
        public override bool CanRead => true;
        public override bool CanSeek => false;
        public override bool CanWrite => false;
        public override long Length => throw new NotSupportedException();
        public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }
        public override void Flush() => throw new NotSupportedException();
        public override int Read(byte[] buffer, int offset, int count) => throw new NotSupportedException();
        public override async ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken cancellationToken = default)
        {
            await Task.Delay(Timeout.InfiniteTimeSpan, cancellationToken);
            return 0;
        }
        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
        public override void SetLength(long value) => throw new NotSupportedException();
        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
    }

    private static FashionClipEmbeddingClient CreateClient(HttpClient httpClient) =>
        new(httpClient, Options.Create(new FashionClipCatalogOptions
        {
            BaseUrl = "http://127.0.0.1:8766/",
            ApiToken = Token
        }));

    private static HttpResponseMessage JsonResponse(string json) => new(HttpStatusCode.OK)
    {
        Content = new StringContent(json, Encoding.UTF8, "application/json")
    };

    private static string EmbeddingJson(
        string model = "fashionclip", int dimension = 512, float[]? values = null)
    {
        values ??= [1f, .. Enumerable.Repeat(0f, 511)];
        return JsonSerializer.Serialize(new
        {
            model,
            embedding_version = Version,
            dimension,
            embedding = values
        });
    }

    private sealed class StubHandler(
        Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> responseFactory)
        : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request, CancellationToken cancellationToken) =>
            responseFactory(request, cancellationToken);
    }
}
