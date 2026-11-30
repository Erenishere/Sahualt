using Npgsql;
using SahulatAI.Infrastructure.Persistence;

namespace SahulatAI.Api.Services;

public sealed class SearchTelemetryRetention(
    IServiceProvider services, IConfiguration configuration, ILogger<SearchTelemetryRetention> logger)
    : BackgroundService
{
    private const int BatchSize = 5000;

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var writer = services.GetService<CatalogWriterDataSource>();
        if (writer is null) return;
        var retentionDays = configuration.GetValue("SearchTelemetry:RetentionDays", 30);
        if (retentionDays is < 1 or > 365)
        {
            logger.LogError("Search telemetry retention must be between 1 and 365 days; cleanup is disabled.");
            return;
        }

        using var timer = new PeriodicTimer(TimeSpan.FromHours(1));
        do
        {
            try
            {
                // Bounded work per cycle prevents a backlog from monopolizing the database.
                await using var command = writer.DataSource.CreateCommand(
                    "SELECT search.purge_search_telemetry_v1(@days, @batch_size)");
                command.Parameters.AddWithValue("days", retentionDays);
                command.Parameters.AddWithValue("batch_size", BatchSize);
                var removed = (int)(await command.ExecuteScalarAsync(stoppingToken) ?? 0);
                if (removed > 0) logger.LogInformation("Expired {Count} search telemetry records.", removed);
                if (removed == BatchSize) logger.LogWarning("Search telemetry retention backlog remains; cleanup will continue next hour.");
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception error) when (error is NpgsqlException or TimeoutException)
            {
                logger.LogWarning("Search telemetry retention failed ({ErrorType}); retrying next hour.", error.GetType().Name);
            }
        } while (await timer.WaitForNextTickAsync(stoppingToken));
    }
}
