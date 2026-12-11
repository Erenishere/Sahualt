using System.Security.Cryptography;
using Amazon.S3;
using Microsoft.Extensions.Logging;
using Npgsql;
using SahulatAI.Application.Features.Catalog;

namespace SahulatAI.Infrastructure.Persistence;

public sealed class PostgresProductImageWriter(
    CatalogWriterDataSource writer,
    IProductImageObjectStore store,
    ILogger<PostgresProductImageWriter> logger) : IProductImageWriter
{
    public async Task<UploadedProductImage?> UploadAsync(Guid userId, Guid vendorId, Guid productId,
        byte[] bytes, string mimeType, int width, int height, CancellationToken cancellationToken)
    {
        const string preflightSql = """
            SELECT EXISTS (
                SELECT 1 FROM catalog.products p
                JOIN catalog.vendors v ON v.id = p.vendor_id
                JOIN iam.vendor_memberships m ON m.vendor_id = v.id
                JOIN iam.users u ON u.id = m.user_id
                WHERE p.id = @product_id AND p.vendor_id = @vendor_id AND p.status = 'draft'
                  AND u.id = @user_id AND u.status = 'active'
                  AND m.status = 'active' AND m.role IN ('owner', 'manager', 'staff')
                  AND v.status = 'active'
            )
            """;
        await using (var preflight = writer.DataSource.CreateCommand(preflightSql))
        {
            preflight.Parameters.AddWithValue("user_id", userId);
            preflight.Parameters.AddWithValue("vendor_id", vendorId);
            preflight.Parameters.AddWithValue("product_id", productId);
            if (await preflight.ExecuteScalarAsync(cancellationToken) is not true)
                return null;
        }

        var extension = mimeType == "image/png" ? "png" : "jpg";
        var key = $"vendors/{vendorId:D}/products/{productId:D}/{Guid.NewGuid():N}.{extension}";
        var checksum = Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();
        await store.PutAsync(key, bytes, mimeType, cancellationToken);
        var commitAttempted = false;
        try
        {
            await using var connection = await writer.DataSource.OpenConnectionAsync(cancellationToken);
            await using var transaction = await connection.BeginTransactionAsync(cancellationToken);
            if (!await LockDraftAsync(connection, transaction, userId, vendorId, productId, cancellationToken))
            {
                await TryDeleteAsync(key);
                return null;
            }
            await using var count = new NpgsqlCommand("""
                SELECT count(*)::int FROM catalog.product_images
                WHERE product_id = @product_id AND status = 'active' AND archived_at IS NULL
                """, connection, transaction);
            count.Parameters.AddWithValue("product_id", productId);
            if (await count.ExecuteScalarAsync(cancellationToken) is int active && active >= 5)
                throw new ProductImageLimitException();

            const string sql = """
                INSERT INTO catalog.product_images (
                    product_id, storage_key, mime_type, width, height, sha256, status, is_primary, sort_order
                )
                SELECT p.id, @storage_key, @mime_type, @width, @height, @sha256, 'active',
                       NOT EXISTS (
                           SELECT 1 FROM catalog.product_images existing
                           WHERE existing.product_id = p.id AND existing.is_primary
                             AND existing.variant_id IS NULL AND existing.archived_at IS NULL
                       ),
                       COALESCE((SELECT max(existing.sort_order) FROM catalog.product_images existing
                           WHERE existing.product_id = p.id AND existing.variant_id IS NULL
                             AND existing.status = 'active' AND existing.archived_at IS NULL), -1) + 1
                FROM catalog.products p
                JOIN catalog.vendors v ON v.id = p.vendor_id
                JOIN iam.vendor_memberships m ON m.vendor_id = v.id
                JOIN iam.users u ON u.id = m.user_id
                WHERE p.id = @product_id AND p.vendor_id = @vendor_id AND p.status = 'draft'
                  AND u.id = @user_id AND u.status = 'active'
                  AND m.status = 'active' AND m.role IN ('owner', 'manager', 'staff')
                  AND v.status = 'active'
                RETURNING id
                """;
            await using var command = new NpgsqlCommand(sql, connection, transaction);
            command.Parameters.AddWithValue("user_id", userId);
            command.Parameters.AddWithValue("vendor_id", vendorId);
            command.Parameters.AddWithValue("product_id", productId);
            command.Parameters.AddWithValue("storage_key", key);
            command.Parameters.AddWithValue("mime_type", mimeType);
            command.Parameters.AddWithValue("width", width);
            command.Parameters.AddWithValue("height", height);
            command.Parameters.AddWithValue("sha256", checksum);
            var result = await command.ExecuteScalarAsync(cancellationToken);
            if (result is Guid imageId)
            {
                commitAttempted = true;
                await transaction.CommitAsync(cancellationToken);
                return new UploadedProductImage(imageId, mimeType, width, height);
            }
        }
        catch
        {
            // A connection can fail after the commit. Retain the object when the database outcome is uncertain.
            if (!commitAttempted) await TryDeleteAsync(key);
            throw;
        }
        await TryDeleteAsync(key);
        return null;
    }

    public async Task<bool> ArchiveAsync(Guid userId, Guid vendorId, Guid productId, Guid imageId,
        CancellationToken cancellationToken)
    {
        await using var connection = await writer.DataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);
        if (!await LockDraftAsync(connection, transaction, userId, vendorId, productId, cancellationToken))
            return false;

        const string sql = """
            UPDATE catalog.product_images im
            SET status = 'archived', archived_at = now(), updated_at = now()
            FROM catalog.products p
            JOIN catalog.vendors v ON v.id = p.vendor_id
            JOIN iam.vendor_memberships m ON m.vendor_id = v.id
            JOIN iam.users u ON u.id = m.user_id
            WHERE im.id = @image_id AND im.product_id = @product_id
              AND p.id = im.product_id AND p.vendor_id = @vendor_id AND p.status = 'draft'
              AND im.status = 'active' AND im.archived_at IS NULL
              AND u.id = @user_id AND u.status = 'active'
              AND m.status = 'active' AND m.role IN ('owner', 'manager', 'staff')
              AND v.status = 'active'
            RETURNING im.storage_key, (im.variant_id IS NULL AND im.is_primary)
            """;
        string storageKey;
        bool removedCover;
        await using (var command = new NpgsqlCommand(sql, connection, transaction))
        {
            command.Parameters.AddWithValue("image_id", imageId);
            command.Parameters.AddWithValue("product_id", productId);
            command.Parameters.AddWithValue("vendor_id", vendorId);
            command.Parameters.AddWithValue("user_id", userId);
            await using var archived = await command.ExecuteReaderAsync(cancellationToken);
            if (!await archived.ReadAsync(cancellationToken)) return false;
            storageKey = archived.GetString(0);
            removedCover = archived.GetBoolean(1);
        }
        if (removedCover)
        {
            await using var promote = new NpgsqlCommand("""
                UPDATE catalog.product_images SET is_primary = true, updated_at = now()
                WHERE id = (
                    SELECT id FROM catalog.product_images
                    WHERE product_id = @product_id AND variant_id IS NULL AND status = 'active' AND archived_at IS NULL
                    ORDER BY sort_order, id LIMIT 1
                )
                """, connection, transaction);
            promote.Parameters.AddWithValue("product_id", productId);
            await promote.ExecuteNonQueryAsync(cancellationToken);
        }
        await transaction.CommitAsync(cancellationToken);
        try
        {
            await store.DeleteAsync(storageKey, CancellationToken.None);
        }
        catch (Exception error) when (error is AmazonS3Exception or IOException or UnauthorizedAccessException)
        {
            logger.LogError(error, "Could not remove archived product image object {StorageKey}", storageKey);
        }
        return true;
    }

    public async Task<ProductImageOrderResult> ReorderAsync(Guid userId, Guid vendorId, Guid productId,
        IReadOnlyList<Guid> imageIds, CancellationToken cancellationToken)
    {
        await using var connection = await writer.DataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);
        if (!await LockDraftAsync(connection, transaction, userId, vendorId, productId, cancellationToken))
            return ProductImageOrderResult.DraftNotFound;

        await using var gallery = new NpgsqlCommand("""
            SELECT array_agg(id) FROM catalog.product_images
            WHERE product_id = @product_id AND variant_id IS NULL AND status = 'active' AND archived_at IS NULL
            """, connection, transaction);
        gallery.Parameters.AddWithValue("product_id", productId);
        if (await gallery.ExecuteScalarAsync(cancellationToken) is not Guid[] current ||
            current.Length != imageIds.Count || !current.ToHashSet().SetEquals(imageIds))
            return ProductImageOrderResult.GalleryChanged;

        // The partial unique index checks each updated row, so clear the old cover before setting a new one.
        await using var clearCover = new NpgsqlCommand("""
            UPDATE catalog.product_images SET is_primary = false, updated_at = now()
            WHERE product_id = @product_id AND variant_id IS NULL AND is_primary AND archived_at IS NULL
            """, connection, transaction);
        clearCover.Parameters.AddWithValue("product_id", productId);
        await clearCover.ExecuteNonQueryAsync(cancellationToken);

        await using var reorder = new NpgsqlCommand("""
            UPDATE catalog.product_images im
            SET sort_order = (ordered.position - 1)::int, is_primary = ordered.position = 1, updated_at = now()
            FROM unnest(@image_ids::uuid[]) WITH ORDINALITY AS ordered(id, position)
            WHERE im.id = ordered.id AND im.product_id = @product_id
            """, connection, transaction);
        reorder.Parameters.AddWithValue("product_id", productId);
        reorder.Parameters.AddWithValue("image_ids", imageIds.ToArray());
        await reorder.ExecuteNonQueryAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return ProductImageOrderResult.Saved;
    }

    private static async Task<bool> LockDraftAsync(NpgsqlConnection connection, NpgsqlTransaction transaction,
        Guid userId, Guid vendorId, Guid productId, CancellationToken cancellationToken)
    {
        await using var command = new NpgsqlCommand("""
            SELECT p.id FROM catalog.products p
            JOIN catalog.vendors v ON v.id = p.vendor_id
            JOIN iam.vendor_memberships m ON m.vendor_id = v.id
            JOIN iam.users u ON u.id = m.user_id
            WHERE p.id = @product_id AND p.vendor_id = @vendor_id AND p.status = 'draft'
              AND u.id = @user_id AND u.status = 'active'
              AND m.status = 'active' AND m.role IN ('owner', 'manager', 'staff') AND v.status = 'active'
            FOR UPDATE OF p
            """, connection, transaction);
        command.Parameters.AddWithValue("product_id", productId);
        command.Parameters.AddWithValue("vendor_id", vendorId);
        command.Parameters.AddWithValue("user_id", userId);
        return await command.ExecuteScalarAsync(cancellationToken) is Guid;
    }

    private async Task TryDeleteAsync(string key)
    {
        try { await store.DeleteAsync(key, CancellationToken.None); }
        catch (Exception error) { logger.LogError(error, "Could not remove orphaned product image {StorageKey}", key); }
    }
}

public sealed class PostgresProductImageReader(NpgsqlDataSource reader, IProductImageObjectStore store)
    : IProductImageReader
{
    public async Task<ProductImageContent?> GetAsync(Guid userId, Guid vendorId, Guid productId,
        Guid imageId, CancellationToken cancellationToken)
    {
        const string sql = """
            SELECT im.storage_key, im.mime_type
            FROM catalog.product_images im
            JOIN catalog.products p ON p.id = im.product_id
            WHERE im.id = @image_id AND im.product_id = @product_id
              AND im.status = 'active' AND im.archived_at IS NULL
              AND p.vendor_id = @vendor_id AND p.status <> 'archived'
              AND EXISTS (
                  SELECT 1 FROM iam.vendor_memberships m
                  JOIN iam.users u ON u.id = m.user_id
                  JOIN catalog.vendors v ON v.id = m.vendor_id
                  WHERE m.user_id = @user_id AND m.vendor_id = @vendor_id
                    AND m.status = 'active' AND u.status = 'active' AND v.status = 'active'
              )
            """;
        await using var command = reader.CreateCommand(sql);
        command.Parameters.AddWithValue("user_id", userId);
        command.Parameters.AddWithValue("vendor_id", vendorId);
        command.Parameters.AddWithValue("product_id", productId);
        command.Parameters.AddWithValue("image_id", imageId);
        string key;
        string mimeType;
        await using (var result = await command.ExecuteReaderAsync(cancellationToken))
        {
            if (!await result.ReadAsync(cancellationToken)) return null;
            key = result.GetString(0);
            mimeType = result.GetString(1);
        }
        try { return new ProductImageContent(await store.GetAsync(key, cancellationToken), mimeType); }
        catch (AmazonS3Exception error) when (error.StatusCode == System.Net.HttpStatusCode.NotFound)
        {
            return null;
        }
        catch (FileNotFoundException)
        {
            return null;
        }
    }
}

public sealed class UnavailableProductImageStore : IProductImageWriter, IProductImageReader
{
    public Task<UploadedProductImage?> UploadAsync(Guid userId, Guid vendorId, Guid productId,
        byte[] bytes, string mimeType, int width, int height, CancellationToken cancellationToken) =>
        throw new ProductImageStoreUnavailableException();

    public Task<bool> ArchiveAsync(Guid userId, Guid vendorId, Guid productId, Guid imageId,
        CancellationToken cancellationToken) => throw new ProductImageStoreUnavailableException();

    public Task<ProductImageOrderResult> ReorderAsync(Guid userId, Guid vendorId, Guid productId,
        IReadOnlyList<Guid> imageIds, CancellationToken cancellationToken) => throw new ProductImageStoreUnavailableException();

    public Task<ProductImageContent?> GetAsync(Guid userId, Guid vendorId, Guid productId,
        Guid imageId, CancellationToken cancellationToken) =>
        throw new ProductImageStoreUnavailableException();
}
