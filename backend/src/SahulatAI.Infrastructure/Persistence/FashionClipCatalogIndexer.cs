using System.Security.Cryptography;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Npgsql;
using NpgsqlTypes;
using SahulatAI.Infrastructure.ML;

namespace SahulatAI.Infrastructure.Persistence;

public sealed class FashionClipCatalogIndexer(
    CatalogWriterDataSource writer,
    IProductImageObjectStore imageStore,
    IFashionClipEmbeddingClient embeddings,
    ILogger<FashionClipCatalogIndexer> logger,
    IOptions<FashionClipCatalogOptions> options) : BackgroundService
{
    private const int MaxAttempts = 8;

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var delay = TimeSpan.FromSeconds(Math.Clamp(options.Value.PollIntervalSeconds, 1, 30));
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                var identity = await embeddings.GetIdentityAsync(stoppingToken);
                var job = await ClaimAsync(identity, stoppingToken);
                if (job is null)
                {
                    await Task.Delay(delay, stoppingToken);
                    continue;
                }

                await ProcessAsync(job, identity, stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception error)
            {
                logger.LogWarning("FashionCLIP catalog indexing cycle failed ({ErrorType}).",
                    error.GetType().Name);
                await Task.Delay(TimeSpan.FromSeconds(5), stoppingToken);
            }
        }
    }

    private async Task<IndexJob?> ClaimAsync(
        FashionClipEmbeddingIdentity identity, CancellationToken cancellationToken)
    {
        const string sql = """
            WITH candidate AS (
                SELECT e.image_id, e.status
                FROM search.experimental_fashionclip_image_index_v1 e
                JOIN catalog.product_images im ON im.id = e.image_id
                WHERE im.status = 'active' AND im.archived_at IS NULL
                  AND (
                      e.status = 'pending'
                      OR (e.status = 'failed' AND e.attempt_count < @max_attempts
                          AND e.next_attempt_at <= now())
                      OR (e.status = 'processing' AND e.locked_at < now() - interval '10 minutes')
                      OR (e.status = 'ready' AND e.embedding_version IS DISTINCT FROM @embedding_version)
                  )
                ORDER BY e.next_attempt_at, e.updated_at, e.image_id
                FOR UPDATE OF e SKIP LOCKED
                LIMIT 1
            )
            UPDATE search.experimental_fashionclip_image_index_v1 e
            SET status = 'processing',
                attempt_count = CASE WHEN candidate.status = 'ready' THEN 1 ELSE e.attempt_count + 1 END,
                locked_at = now(), updated_at = now()
            FROM candidate
            JOIN catalog.product_images im ON im.id = candidate.image_id
            WHERE e.image_id = candidate.image_id
            RETURNING e.image_id, im.storage_key, im.mime_type, im.sha256, e.locked_at, e.attempt_count
            """;
        await using var command = writer.DataSource.CreateCommand(sql);
        command.Parameters.AddWithValue("max_attempts", MaxAttempts);
        command.Parameters.AddWithValue("embedding_version", identity.EmbeddingVersion);
        await using var result = await command.ExecuteReaderAsync(cancellationToken);
        if (!await result.ReadAsync(cancellationToken)) return null;
        return new IndexJob(result.GetGuid(0), result.GetString(1), result.GetString(2),
            result.IsDBNull(3) ? null : result.GetString(3), result.GetDateTime(4), result.GetInt32(5));
    }

    private async Task ProcessAsync(
        IndexJob job, FashionClipEmbeddingIdentity identity, CancellationToken cancellationToken)
    {
        try
        {
            var bytes = await imageStore.GetAsync(job.StorageKey, cancellationToken);
            var checksum = Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();
            if (job.Sha256 is not null && !string.Equals(checksum, job.Sha256, StringComparison.Ordinal))
            {
                await FailAsync(job, "image_checksum_mismatch", cancellationToken);
                logger.LogWarning("FashionCLIP skipped image {ImageId} after checksum mismatch.", job.ImageId);
                return;
            }

            var embedding = await embeddings.EmbedImageAsync(bytes, job.MimeType, cancellationToken);
            if (embedding.EmbeddingVersion != identity.EmbeddingVersion || embedding.Values.Length != 512)
            {
                await FailAsync(job, "embedding_identity_changed", cancellationToken);
                return;
            }

            var updated = await SaveAsync(job, checksum, embedding, cancellationToken);
            if (!updated)
                logger.LogInformation("FashionCLIP ignored stale image indexing result for {ImageId}.", job.ImageId);
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception error)
        {
            await FailAsync(job, ErrorCode(error), CancellationToken.None);
            logger.LogWarning("FashionCLIP could not index image {ImageId} ({ErrorType}).",
                job.ImageId, error.GetType().Name);
        }
    }

    private async Task<bool> SaveAsync(
        IndexJob job, string checksum, FashionClipEmbedding embedding, CancellationToken cancellationToken)
    {
        const string sql = """
            UPDATE search.experimental_fashionclip_image_index_v1 e
            SET embedding = @embedding::public.vector, embedding_version = @embedding_version,
                image_sha256 = @checksum, status = 'ready', locked_at = NULL,
                last_error_code = NULL, next_attempt_at = now(), updated_at = now()
            WHERE e.image_id = @image_id AND e.status = 'processing'
              AND e.locked_at = @locked_at AND e.attempt_count = @attempt_count
              AND EXISTS (
                  SELECT 1 FROM catalog.product_images im
                  WHERE im.id = e.image_id AND im.storage_key = @storage_key
                    AND im.status = 'active' AND im.archived_at IS NULL
                    AND im.sha256 IS NOT DISTINCT FROM @stored_checksum
              )
            """;
        await using var command = writer.DataSource.CreateCommand(sql);
        command.Parameters.AddWithValue("embedding", FormatVector(embedding.Values));
        command.Parameters.AddWithValue("embedding_version", embedding.EmbeddingVersion);
        command.Parameters.AddWithValue("checksum", checksum);
        command.Parameters.AddWithValue("image_id", job.ImageId);
        command.Parameters.AddWithValue("locked_at", job.LockedAt);
        command.Parameters.AddWithValue("attempt_count", job.AttemptCount);
        command.Parameters.AddWithValue("storage_key", job.StorageKey);
        command.Parameters.Add("stored_checksum", NpgsqlDbType.Text).Value = (object?)job.Sha256 ?? DBNull.Value;
        return await command.ExecuteNonQueryAsync(cancellationToken) == 1;
    }

    private async Task FailAsync(IndexJob job, string code, CancellationToken cancellationToken)
    {
        const string sql = """
            UPDATE search.experimental_fashionclip_image_index_v1
            SET status = 'failed', locked_at = NULL, last_error_code = @code,
                next_attempt_at = now() + make_interval(secs =>
                    LEAST(3600, power(2, LEAST(attempt_count, 10))::int)), updated_at = now()
            WHERE image_id = @image_id AND status = 'processing'
              AND locked_at = @locked_at AND attempt_count = @attempt_count
            """;
        await using var command = writer.DataSource.CreateCommand(sql);
        command.Parameters.AddWithValue("image_id", job.ImageId);
        command.Parameters.AddWithValue("locked_at", job.LockedAt);
        command.Parameters.AddWithValue("attempt_count", job.AttemptCount);
        command.Parameters.AddWithValue("code", code);
        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    private static string ErrorCode(Exception error) => error switch
    {
        MlInferenceException => "embedding_unavailable",
        FileNotFoundException => "image_missing",
        InvalidDataException => "image_invalid",
        _ => "indexing_failed"
    };

    private static string FormatVector(float[] values) =>
        "[" + string.Join(',', values.Select(value => value.ToString("R", System.Globalization.CultureInfo.InvariantCulture))) + "]";

    private sealed record IndexJob(
        Guid ImageId, string StorageKey, string MimeType, string? Sha256,
        DateTime LockedAt, int AttemptCount);
}
