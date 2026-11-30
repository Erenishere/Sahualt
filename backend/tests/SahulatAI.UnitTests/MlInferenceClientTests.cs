using System.Net;
using System.Security.Cryptography;
using System.Text;
using SahulatAI.Infrastructure.ML;

namespace SahulatAI.UnitTests;

public sealed class MlInferenceClientTests
{
    [Fact]
    public async Task VoiceResponseBodyTimeoutIsReportedAsInferenceFailure()
    {
        var handler = new StubHandler(_ =>
        {
            var content = new StreamContent(new FashionClipEmbeddingClientTests.BlockingStream());
            content.Headers.ContentType = new System.Net.Http.Headers.MediaTypeHeaderValue("application/json");
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = content });
        });
        using var httpClient = new HttpClient(handler) { Timeout = TimeSpan.FromMilliseconds(100) };
        var client = new MlInferenceClient(httpClient, Microsoft.Extensions.Options.Options.Create(Options));

        var error = await Assert.ThrowsAsync<MlInferenceException>(() => client.TranscribeAsync([1], "en"));
        Assert.Contains("timed out", error.Message);
    }

    [Theory]
    [InlineData("http://host.docker.internal:8001/", false, false)]
    [InlineData("http://host.docker.internal:8001/", true, true)]
    [InlineData("http://example.com/", true, false)]
    [InlineData("http://host.docker.internal.example.com/", true, false)]
    public async Task DockerHttpRequiresExplicitLocalProfileAndExactHost(string baseUrl, bool allowDocker, bool allowed)
    {
        var sent = false;
        var handler = new StubHandler(_ => { sent = true; return Task.FromResult(new HttpResponseMessage(HttpStatusCode.ServiceUnavailable)); });
        var options = new MlInferenceOptions { VoiceBaseUrl = baseUrl, AllowDockerHostHttp = allowDocker };
        var client = new MlInferenceClient(new HttpClient(handler), Microsoft.Extensions.Options.Options.Create(options));
        await Assert.ThrowsAsync<MlInferenceException>(() => client.TranscribeAsync([1], "en"));
        Assert.Equal(allowed, sent);
    }

    private static readonly MlInferenceOptions Options = new()
    {
        VisualBaseUrl = "http://127.0.0.1:8000/",
        VisualSourceSystem = "vendor-catalog-v1",
        VisualModel = "openclip",
        VisualEmbeddingVersion = "embedding-v1",
        VoiceBaseUrl = "http://127.0.0.1:8001/"
    };

    [Fact]
    public async Task ImageRequestUsesMultipartContractAndKeepsExternalIdentity()
    {
        var handler = new StubHandler(async request =>
        {
            Assert.Equal("/api/v1/search/image", request.RequestUri!.AbsolutePath);
            Assert.Equal("multipart/form-data", request.Content!.Headers.ContentType!.MediaType);
            var body = await request.Content.ReadAsStringAsync();
            Assert.Contains("name=image", body);
            Assert.Contains("name=top_k", body);
            return Json("""
                {"contract_version":"visual-http-v1","identity_scope":"external","source_system":"vendor-catalog-v1","model":"openclip","embedding_version":"embedding-v1","results":[{"product_id":"external-42","matched_image_id":"img-1","score":0.75}]}
                """);
        });
        var result = await Client(handler).SearchImageAsync([1, 2, 3], "image/png", 1);

        Assert.Equal("vendor-catalog-v1", result.SourceSystem);
        Assert.Equal("external-42", Assert.Single(result.Matches).ExternalProductId);
    }

    [Fact]
    public async Task VoiceRequestUsesRawWavAndChecksAudioHash()
    {
        byte[] audio = [1, 2, 3];
        var hash = Convert.ToHexStringLower(SHA256.HashData(audio));
        var handler = new StubHandler(async request =>
        {
            Assert.Equal("/api/v1/transcriptions", request.RequestUri!.AbsolutePath);
            Assert.Equal("audio/wav", request.Content!.Headers.ContentType!.MediaType);
            Assert.Equal("ur", Assert.Single(request.Headers.GetValues("X-Voice-Language")));
            Assert.Equal(audio, await request.Content.ReadAsByteArrayAsync());
            return Json($$"""
                {"contract_version":"voice-http-v1","language":"ur","text":"سلام","model":"canopy-m","revision":"8b6556c3e06dec24726816e6a32e8be27fdbc881","audio_sha256":"{{hash}}","transcript_checksum":"sha256:{{new string('a', 64)}}"}
                """);
        });
        var result = await Client(handler).TranscribeAsync(audio, "ur");

        Assert.Equal("سلام", result.Text);
        Assert.Equal(hash, result.AudioSha256);
    }

    [Fact]
    public async Task RejectsVisualResponseWithDifferentSource()
    {
        var handler = new StubHandler(_ => Task.FromResult(Json("""
            {"contract_version":"visual-http-v1","identity_scope":"external","source_system":"different","model":"openclip","embedding_version":"embedding-v1","results":[]}
            """)));
        await Assert.ThrowsAsync<MlInferenceException>(() =>
            Client(handler).SearchImageAsync([1], "image/png", 5));
    }

    [Fact]
    public async Task MissingVisualConfigurationIsReportedAsInferenceUnavailable()
    {
        var handler = new StubHandler(_ => throw new Exception("Network must not be called"));
        var client = new MlInferenceClient(
            new HttpClient(handler),
            Microsoft.Extensions.Options.Options.Create(new MlInferenceOptions()));

        await Assert.ThrowsAsync<MlInferenceException>(() =>
            client.SearchImageAsync([1], "image/png", 5));
    }

    [Fact]
    public async Task RejectsUnsupportedVoiceLanguageBeforeNetwork()
    {
        var handler = new StubHandler(_ => throw new Exception("Network must not be called"));
        await Assert.ThrowsAsync<ArgumentException>(() => Client(handler).TranscribeAsync([1], "zz"));
    }

    [Fact]
    public async Task RejectsVoiceResponseForDifferentAudio()
    {
        var handler = new StubHandler(_ => Task.FromResult(Json($$"""
            {"contract_version":"voice-http-v1","language":"en","text":"hello","model":"whisper-large-v3","revision":"06f233fe06e710322aca913c1bc4249a0d71fce1","audio_sha256":"{{new string('0', 64)}}","transcript_checksum":"sha256:{{new string('a', 64)}}"}
            """)));
        await Assert.ThrowsAsync<MlInferenceException>(() => Client(handler).TranscribeAsync([1], "en"));
    }

    [Fact]
    public async Task RejectsOversizedResponse()
    {
        var handler = new StubHandler(_ => Task.FromResult(Json(new string('a', 256 * 1024 + 1))));
        await Assert.ThrowsAsync<MlInferenceException>(() =>
            Client(handler).SearchImageAsync([1], "image/png", 5));
    }

    [Theory]
    [InlineData("en", "whisper-large-v3", "06f233fe06e710322aca913c1bc4249a0d71fce1", true)]
    [InlineData("ur", "canopy-m", "8b6556c3e06dec24726816e6a32e8be27fdbc881", true)]
    [InlineData("sd", "canopy-m", "8b6556c3e06dec24726816e6a32e8be27fdbc881", true)]
    [InlineData("ur", "whisper-large-v3", "06f233fe06e710322aca913c1bc4249a0d71fce1", false)]
    [InlineData("en", "canopy-m", "8b6556c3e06dec24726816e6a32e8be27fdbc881", false)]
    [InlineData("sd", "canopy-m", "wrong-revision", false)]
    public async Task VoiceIdentityMustMatchLanguage(string language, string model, string revision, bool valid)
    {
        byte[] audio = [1];
        var hash = Convert.ToHexStringLower(SHA256.HashData(audio));
        var handler = new StubHandler(_ => Task.FromResult(Json($$"""
            {"contract_version":"voice-http-v1","language":"{{language}}","text":"hello","model":"{{model}}","revision":"{{revision}}","audio_sha256":"{{hash}}","transcript_checksum":"sha256:{{new string('a', 64)}}"}
            """)));
        if (valid) Assert.Equal(model, (await Client(handler).TranscribeAsync(audio, language)).Model);
        else await Assert.ThrowsAsync<MlInferenceException>(() => Client(handler).TranscribeAsync(audio, language));
    }

    [Fact]
    public async Task PashtoUsesSeparateExperimentalContractAndPinnedIdentity()
    {
        byte[] audio = [1];
        var hash = Convert.ToHexStringLower(SHA256.HashData(audio));
        var handler = new StubHandler(request => {
            Assert.Equal("/api/experimental/pashto/transcriptions", request.RequestUri!.AbsolutePath);
            return Task.FromResult(Json($$"""
                {"contract_version":"voice-pashto-experimental-v1","language":"ps","text":"hello","model":"pashto-ghag-whisper-medium","revision":"ed20e00d47d0852ed24f07b4370c0bdac2e5f241","audio_sha256":"{{hash}}","transcript_checksum":"sha256:{{new string('a', 64)}}"}
                """));
        });
        Assert.Equal("pashto-ghag-whisper-medium", (await Client(handler).TranscribeAsync(audio, "ps")).Model);
    }

    [Fact]
    public async Task OfflineVoiceServiceIsReportedAsUnavailable()
    {
        var handler = new StubHandler(_ => throw new HttpRequestException());
        await Assert.ThrowsAsync<MlInferenceException>(() => Client(handler).TranscribeAsync([1], "en"));
    }

    private static MlInferenceClient Client(HttpMessageHandler handler) =>
        new(new HttpClient(handler), Microsoft.Extensions.Options.Options.Create(Options));

    private static HttpResponseMessage Json(string value) => new(HttpStatusCode.OK)
    {
        Content = new StringContent(value, Encoding.UTF8, "application/json")
    };

    private sealed class StubHandler(Func<HttpRequestMessage, Task<HttpResponseMessage>> send) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request, CancellationToken cancellationToken) => send(request);
    }
}
