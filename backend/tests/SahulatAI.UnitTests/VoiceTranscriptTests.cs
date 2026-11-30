using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using SahulatAI.Api.Controllers;
using SahulatAI.Infrastructure.ML;

namespace SahulatAI.UnitTests;

public sealed class VoiceTranscriptTests
{
    [Fact]
    public void LegacyVoiceSearchRequiresReviewInsteadOfTranscribing()
    {
        var result = Assert.IsType<ObjectResult>(Controller().Voice());
        Assert.Equal(410, result.StatusCode);
    }

    [Theory]
    [InlineData("audio/mpeg", "ur", 44)]
    [InlineData("audio/wav", "zz", 44)]
    [InlineData("audio/wav", "ur", 0)]
    [InlineData("audio/wav", "ur", 2_000_001)]
    public async Task InvalidRecordingNeverCallsInference(string mediaType, string language, int length)
    {
        var voice = new VoiceStub();
        var result = await Controller().Transcribe(voice, Audio(mediaType, length), language, default);
        Assert.IsType<BadRequestObjectResult>(result);
        Assert.Equal(0, voice.Calls);
    }

    [Theory]
    [InlineData("en")]
    [InlineData("ur")]
    [InlineData("sd")]
    [InlineData("ps")]
    public async Task TranscriptionReturnsTextWithoutRunningProductSearch(string language)
    {
        var controller = Controller();
        var voice = new VoiceStub();
        var result = Assert.IsType<OkObjectResult>(await controller.Transcribe(voice, Audio(), language, default));
        var json = System.Text.Json.JsonSerializer.Serialize(result.Value);
        Assert.Contains("blue kurta", json);
        Assert.Contains(language, json);
        Assert.Equal("no-store", controller.Response.Headers.CacheControl);
        Assert.Equal(1, voice.Calls);
    }

    [Fact]
    public async Task EmptyTranscriptRequestsRetry()
    {
        Assert.IsType<UnprocessableEntityObjectResult>(await Controller().Transcribe(
            new VoiceStub { Text = " " }, Audio(), "ur", default));
    }

    [Theory]
    [InlineData("ur")]
    [InlineData("ps")]
    public async Task OutageReturnsTypedSearchFallback(string language)
    {
        var result = Assert.IsType<ObjectResult>(await Controller().Transcribe(
            new VoiceStub { Fail = true }, Audio(), language, default));
        Assert.Equal(503, result.StatusCode);
        Assert.Contains("type your search", Assert.IsType<ProblemDetails>(result.Value).Title);
    }

    // A missing search dependency makes accidental search-before-review fail this test.
    private static CatalogSearchController Controller() => new(null!)
    {
        ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() }
    };

    private static FormFile Audio(string mediaType = "audio/wav", int length = 44) =>
        new(new MemoryStream(new byte[length]), 0, length, "audio", "voice-recording.wav")
        { Headers = new HeaderDictionary(), ContentType = mediaType };

    private sealed class VoiceStub : IMlInferenceClient
    {
        public int Calls { get; private set; }
        public string Text { get; init; } = "blue kurta";
        public bool Fail { get; init; }
        public Task<VoiceTranscription> TranscribeAsync(byte[] audio, string language, CancellationToken cancellationToken = default)
        {
            Calls++;
            if (Fail) throw new MlInferenceException("offline");
            return Task.FromResult(new VoiceTranscription(language, Text, "test", "test", "test", "test"));
        }
        public Task<VisualSearchResponse> SearchImageAsync(byte[] image, string mediaType, int topK, CancellationToken cancellationToken = default) => throw new NotSupportedException();
    }
}
