using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using SahulatAI.Api;
using SahulatAI.Infrastructure.ML;

namespace SahulatAI.UnitTests;

public sealed class LocalContainerOptionsTests
{
    [Theory]
    [InlineData("Development", true, true)]
    [InlineData("Development", false, false)]
    [InlineData("Production", true, false)]
    [InlineData("Production", false, false)]
    public void DockerHttpIsOnlyEnabledByTheDevelopmentContainerProfile(string environment, bool profile, bool expected)
    {
        var keys = Path.Combine(Path.GetTempPath(), "sahulat-container-options-" + Guid.NewGuid().ToString("N"));
        try
        {
            using var factory = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
            {
                builder.UseEnvironment(environment);
                builder.UseSetting("ConnectionStrings:AssistantReader", "Host=localhost;Username=assistant_test;Database=sahulat_test");
                builder.UseSetting("ConnectionStrings:IdentityReader", "Host=localhost;Username=identity_test;Database=sahulat_test");
                builder.UseSetting("Frontend:Origin", environment == "Development" ? "http://localhost:3000" : "https://sahulat.example.test");
                builder.UseSetting("DataProtection:KeysPath", keys);
                builder.UseSetting("LocalRuntime:AllowDockerHostHttp", profile.ToString());
                builder.UseSetting("MlServices:AllowDockerHostHttp", "true");
            });
            Assert.Equal(expected, factory.Services.GetRequiredService<IOptions<MlInferenceOptions>>().Value.AllowDockerHostHttp);
        }
        finally
        {
            if (Directory.Exists(keys)) Directory.Delete(keys, recursive: true);
        }
    }
}
