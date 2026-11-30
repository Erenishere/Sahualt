using Npgsql;
using SahulatAI.Application.Features.Marketplace;

namespace SahulatAI.Infrastructure.Persistence;

public sealed partial class PostgresAccountStore
{
    private static async Task<bool> LockCustomerAsync(NpgsqlConnection connection,NpgsqlTransaction transaction,Guid userId,CancellationToken token)
    {
        await using var command=new NpgsqlCommand("""
            SELECT u.id FROM iam.users u JOIN iam.user_roles r ON r.user_id=u.id
            WHERE u.id=@user AND u.status='active' AND r.role='customer' AND r.status='active' FOR UPDATE OF u
            """,connection,transaction);
        command.Parameters.AddWithValue("user",userId);return await command.ExecuteScalarAsync(token) is Guid;
    }

    public async Task<CommerceWriteResult> ArchiveAddressAsync(Guid userId,Guid addressId,DateTimeOffset? expectedUpdatedAt,CancellationToken token)
    {
        await using var connection=await commerce.DataSource.OpenConnectionAsync(token);await using var transaction=await connection.BeginTransactionAsync(token);
        if(!await LockCustomerAsync(connection,transaction,userId,token))return CommerceWriteResult.NotFound;
        bool wasDefault;
        await using(var owned=new NpgsqlCommand("SELECT is_default,updated_at,archived_at FROM iam.customer_addresses WHERE id=@id AND user_id=@user FOR UPDATE",connection,transaction))
        {
            owned.Parameters.AddWithValue("id",addressId);owned.Parameters.AddWithValue("user",userId);await using var row=await owned.ExecuteReaderAsync(token);
            if(!await row.ReadAsync(token))return CommerceWriteResult.NotFound;
            if(!row.IsDBNull(2))return CommerceWriteResult.Updated;
            if(expectedUpdatedAt is not null && row.GetFieldValue<DateTimeOffset>(1)!=expectedUpdatedAt)return CommerceWriteResult.Conflict;
            wasDefault=row.GetBoolean(0);
        }
        await using(var archive=new NpgsqlCommand("UPDATE iam.customer_addresses SET archived_at=now(),is_default=false,updated_at=now() WHERE id=@id AND user_id=@user",connection,transaction))
        {archive.Parameters.AddWithValue("id",addressId);archive.Parameters.AddWithValue("user",userId);await archive.ExecuteNonQueryAsync(token);}
        if(wasDefault)
        {
            await using var next=new NpgsqlCommand("""
                UPDATE iam.customer_addresses SET is_default=true,updated_at=now()
                WHERE id=(SELECT id FROM iam.customer_addresses WHERE user_id=@user AND archived_at IS NULL ORDER BY created_at,id LIMIT 1)
                """,connection,transaction);
            next.Parameters.AddWithValue("user",userId);await next.ExecuteNonQueryAsync(token);
        }
        await transaction.CommitAsync(token);return CommerceWriteResult.Updated;
    }

    public async Task<IReadOnlyList<FollowedStore>?> GetFollowedStoresAsync(Guid userId,CancellationToken token)
    {
        await using var command=commerce.DataSource.CreateCommand("""
            SELECT v.id,v.display_name,v.slug,v.status='active',f.created_at FROM commerce.followed_stores f JOIN catalog.vendors v ON v.id=f.vendor_id
            WHERE f.user_id=@user AND EXISTS(SELECT 1 FROM iam.users u JOIN iam.user_roles r ON r.user_id=u.id
              WHERE u.id=@user AND u.status='active' AND r.role='customer' AND r.status='active') ORDER BY f.created_at DESC,v.id LIMIT 100
            """);
        command.Parameters.AddWithValue("user",userId);await using var reader=await command.ExecuteReaderAsync(token);var rows=new List<FollowedStore>();
        while(await reader.ReadAsync(token))rows.Add(new(reader.GetGuid(0),reader.GetString(1),reader.GetString(2),reader.GetBoolean(3),reader.GetFieldValue<DateTimeOffset>(4)));
        return rows;
    }

    public async Task<CommerceWriteResult> FollowStoreAsync(Guid userId,Guid vendorId,bool follow,CancellationToken token)
    {
        await using var connection=await commerce.DataSource.OpenConnectionAsync(token);await using var transaction=await connection.BeginTransactionAsync(token);
        if(!await LockCustomerAsync(connection,transaction,userId,token))return CommerceWriteResult.NotFound;
        if(follow)
        {
            await using var count=new NpgsqlCommand("SELECT count(*)>=100 AND NOT EXISTS(SELECT 1 FROM commerce.followed_stores WHERE user_id=@user AND vendor_id=@vendor) FROM commerce.followed_stores WHERE user_id=@user",connection,transaction);
            count.Parameters.AddWithValue("user",userId);count.Parameters.AddWithValue("vendor",vendorId);
            if(await count.ExecuteScalarAsync(token) is true)throw new AccountConflictException("You can follow up to 100 stores. Unfollow one before adding another.");
        }
        await using var write=new NpgsqlCommand(follow?"""
            INSERT INTO commerce.followed_stores(user_id,vendor_id) SELECT @user,id FROM catalog.vendors WHERE id=@vendor AND status='active'
            ON CONFLICT(user_id,vendor_id) DO NOTHING
            """:"DELETE FROM commerce.followed_stores WHERE user_id=@user AND vendor_id=@vendor",connection,transaction);
        write.Parameters.AddWithValue("user",userId);write.Parameters.AddWithValue("vendor",vendorId);var changed=await write.ExecuteNonQueryAsync(token);
        if(follow && changed==0)
        {
            await using var exists=new NpgsqlCommand("SELECT EXISTS(SELECT 1 FROM commerce.followed_stores WHERE user_id=@user AND vendor_id=@vendor)",connection,transaction);
            exists.Parameters.AddWithValue("user",userId);exists.Parameters.AddWithValue("vendor",vendorId);
            if(await exists.ExecuteScalarAsync(token) is not true)return CommerceWriteResult.NotFound;
        }
        await transaction.CommitAsync(token);return CommerceWriteResult.Updated;
    }
}
