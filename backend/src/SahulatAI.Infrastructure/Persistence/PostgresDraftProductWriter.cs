using Npgsql;
using NpgsqlTypes;
using SahulatAI.Application.Features.Catalog;

namespace SahulatAI.Infrastructure.Persistence;

public sealed class PostgresDraftProductWriter(CatalogWriterDataSource writer) : IDraftProductWriter
{
    public async Task<DraftProduct?> CreateAsync(
        Guid userId, Guid vendorId, CreateDraftProduct request, CancellationToken cancellationToken)
    {
        const string scope = """
            FROM iam.users u
            JOIN iam.vendor_memberships m ON m.user_id = u.id
            JOIN catalog.vendors v ON v.id = m.vendor_id
            WHERE u.id = @user_id AND m.vendor_id = @vendor_id
              AND u.status = 'active' AND m.status = 'active' AND v.status = 'active'
              AND m.role IN ('owner', 'manager', 'staff')
            """;
        string sql = $"""
            INSERT INTO catalog.products (
                id, vendor_id, name, description, category_id, status, created_by_user_id, updated_by_user_id
            )
            SELECT COALESCE(@draft_id, uuidv7()), @vendor_id, @name, @description, @category_id, 'draft', u.id, u.id
            {scope}
              AND (@category_id IS NULL OR EXISTS (
                  SELECT 1 FROM catalog.categories WHERE id = @category_id AND status = 'active'
              ))
            ON CONFLICT (id) DO NOTHING
            RETURNING id, name, status
            """;
        await using var command = writer.DataSource.CreateCommand(sql);
        command.Parameters.AddWithValue("user_id", userId);
        command.Parameters.AddWithValue("vendor_id", vendorId);
        command.Parameters.AddWithValue("name", request.Name);
        command.Parameters.AddWithValue("description", request.Description);
        command.Parameters.Add("category_id", NpgsqlDbType.Uuid).Value = (object?)request.CategoryId ?? DBNull.Value;
        command.Parameters.Add("draft_id", NpgsqlDbType.Uuid).Value = (object?)request.DraftId ?? DBNull.Value;
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            if (await reader.ReadAsync(cancellationToken)) return new DraftProduct(reader.GetGuid(0), reader.GetString(1), reader.GetString(2));
        }
        if (request.DraftId is null) return null;

        // A separate read sees a concurrent draft creation after the unique-key check finishes.
        await using var existing = writer.DataSource.CreateCommand($"""
            SELECT p.id, p.name, p.status FROM catalog.products p
            WHERE p.id = @draft_id AND p.vendor_id = @vendor_id AND p.created_by_user_id = @user_id
              AND p.archived_at IS NULL AND EXISTS (SELECT 1 {scope})
            """);
        existing.Parameters.AddWithValue("draft_id", request.DraftId.Value);
        existing.Parameters.AddWithValue("vendor_id", vendorId);
        existing.Parameters.AddWithValue("user_id", userId);
        await using var found = await existing.ExecuteReaderAsync(cancellationToken);
        return await found.ReadAsync(cancellationToken) ? new DraftProduct(found.GetGuid(0), found.GetString(1), found.GetString(2)) : null;
    }
}

public sealed class UnavailableDraftProductWriter : IDraftProductWriter
{
    public Task<DraftProduct?> CreateAsync(
        Guid userId, Guid vendorId, CreateDraftProduct request, CancellationToken cancellationToken) =>
        throw new CatalogWriteUnavailableException();
}

public sealed class CatalogWriterDataSource(NpgsqlDataSource dataSource) : IAsyncDisposable
{
    public NpgsqlDataSource DataSource { get; } = dataSource;

    public ValueTask DisposeAsync() => DataSource.DisposeAsync();
}
