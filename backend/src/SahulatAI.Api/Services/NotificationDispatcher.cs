using Npgsql;
using SahulatAI.Infrastructure.Persistence;

namespace SahulatAI.Api.Services;

public sealed class NotificationDispatcher(CommerceDataSource commerce,ILogger<NotificationDispatcher> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer=new PeriodicTimer(TimeSpan.FromSeconds(2));string? lastFailure=null;
        do
        {
            try
            {
                await using var command=commerce.DataSource.CreateCommand("SELECT integration.dispatch_notifications(25)");
                await command.ExecuteScalarAsync(stoppingToken);lastFailure=null;
            }
            catch(OperationCanceledException) when(stoppingToken.IsCancellationRequested){return;}
            catch(NpgsqlException error)
            {
                var reason=error is PostgresException postgres?postgres.SqlState:"connection";
                if(lastFailure!=reason)logger.LogWarning("Notification dispatch unavailable ({Reason}); checking again without changing schema or grants.",reason);
                lastFailure=reason;
            }
        }while(await timer.WaitForNextTickAsync(stoppingToken));
    }
}
