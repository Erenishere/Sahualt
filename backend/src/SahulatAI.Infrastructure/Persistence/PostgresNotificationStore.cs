using Npgsql;
using NpgsqlTypes;
using SahulatAI.Application.Features.Marketplace;

namespace SahulatAI.Infrastructure.Persistence;

public sealed class PostgresNotificationStore(CommerceDataSource commerce) : INotificationStore
{
    private async Task<bool> ActiveAsync(Guid userId,CancellationToken token)
    {
        await using var command=commerce.DataSource.CreateCommand("SELECT EXISTS(SELECT 1 FROM iam.users WHERE id=@user AND status='active')");
        command.Parameters.AddWithValue("user",userId);return await command.ExecuteScalarAsync(token) is true;
    }

    public async Task<NotificationPage?> GetInboxAsync(Guid userId,int limit,bool unreadOnly,NotificationCursor? cursor,CancellationToken token)
    {
        if(!await ActiveAsync(userId,token))return null;
        await using var command=commerce.DataSource.CreateCommand("""
            SELECT id,type,title,body,target_path,occurred_at,read_at FROM integration.notifications
            WHERE user_id=@user AND (NOT @unread OR read_at IS NULL)
              AND (@id IS NULL OR (read_at IS NOT NULL)>@read OR ((read_at IS NOT NULL)=@read AND (occurred_at,id)<(@at,@id)))
            ORDER BY (read_at IS NOT NULL),occurred_at DESC,id DESC LIMIT @limit
            """);
        command.Parameters.AddWithValue("user",userId);command.Parameters.AddWithValue("unread",unreadOnly);
        command.Parameters.Add("id",NpgsqlDbType.Uuid).Value=(object?)cursor?.Id??DBNull.Value;
        command.Parameters.AddWithValue("read",cursor?.Read??false);command.Parameters.AddWithValue("at",cursor?.OccurredAt??DateTimeOffset.UnixEpoch);
        command.Parameters.AddWithValue("limit",limit+1);
        var items=new List<AccountNotification>();
        await using(var reader=await command.ExecuteReaderAsync(token))
            while(await reader.ReadAsync(token))items.Add(new(reader.GetGuid(0),reader.GetString(1),reader.GetString(2),reader.GetString(3),reader.GetString(4),reader.GetFieldValue<DateTimeOffset>(5),reader.IsDBNull(6)?null:reader.GetFieldValue<DateTimeOffset>(6)));
        string? next=null;
        if(items.Count>limit){items.RemoveAt(items.Count-1);var last=items[^1];next=new NotificationCursor(last.ReadAt is not null,last.OccurredAt,last.NotificationId).Encode();}
        await using var count=commerce.DataSource.CreateCommand("SELECT count(*)::int FROM integration.notifications WHERE user_id=@user AND read_at IS NULL");
        count.Parameters.AddWithValue("user",userId);
        return new(items,next,(int)(await count.ExecuteScalarAsync(token))!);
    }

    public async Task<CommerceWriteResult> MarkReadAsync(Guid userId,Guid notificationId,bool read,CancellationToken token)
    {
        await using var command=commerce.DataSource.CreateCommand("""
            UPDATE integration.notifications SET read_at=CASE WHEN @read THEN COALESCE(read_at,now()) ELSE NULL END
            WHERE id=@id AND user_id=@user AND EXISTS(SELECT 1 FROM iam.users WHERE id=@user AND status='active') RETURNING id
            """);
        command.Parameters.AddWithValue("user",userId);command.Parameters.AddWithValue("id",notificationId);command.Parameters.AddWithValue("read",read);
        return await command.ExecuteScalarAsync(token) is Guid?CommerceWriteResult.Updated:CommerceWriteResult.NotFound;
    }

    public async Task<NotificationPreferences?> GetPreferencesAsync(Guid userId,CancellationToken token)
    {
        if(!await ActiveAsync(userId,token))return null;
        await using var command=commerce.DataSource.CreateCommand("""
            SELECT t.type,COALESCE(p.enabled,true) FROM integration.notification_types t
            LEFT JOIN integration.notification_preferences p ON p.event_type=t.type AND p.user_id=@user AND p.channel='in_app' ORDER BY t.type
            """);
        command.Parameters.AddWithValue("user",userId);await using var reader=await command.ExecuteReaderAsync(token);
        var result=new List<NotificationPreference>();while(await reader.ReadAsync(token))result.Add(new(reader.GetString(0),"in_app",reader.GetBoolean(1)));
        return new(result,["in_app"]);
    }

    public async Task<CommerceWriteResult> SavePreferencesAsync(Guid userId,IReadOnlyList<NotificationPreference> preferences,CancellationToken token)
    {
        await using var connection=await commerce.DataSource.OpenConnectionAsync(token);await using var transaction=await connection.BeginTransactionAsync(token);
        await using(var user=new NpgsqlCommand("SELECT id FROM iam.users WHERE id=@user AND status='active' FOR UPDATE",connection,transaction))
        {user.Parameters.AddWithValue("user",userId);if(await user.ExecuteScalarAsync(token) is not Guid)return CommerceWriteResult.NotFound;}
        foreach(var preference in preferences.OrderBy(p=>p.EventType,StringComparer.Ordinal))
        {
            await using var write=new NpgsqlCommand("""
                INSERT INTO integration.notification_preferences(user_id,event_type,channel,enabled) VALUES(@user,@type,@channel,@enabled)
                ON CONFLICT(user_id,event_type,channel) DO UPDATE SET enabled=EXCLUDED.enabled,updated_at=now()
                """,connection,transaction);
            write.Parameters.AddWithValue("user",userId);write.Parameters.AddWithValue("type",preference.EventType);
            write.Parameters.AddWithValue("channel",preference.Channel);write.Parameters.AddWithValue("enabled",preference.Enabled);await write.ExecuteNonQueryAsync(token);
        }
        await transaction.CommitAsync(token);return CommerceWriteResult.Updated;
    }
}

public sealed class UnavailableNotificationStore : INotificationStore
{
    private static Task<T> Fail<T>()=>Task.FromException<T>(new CommerceUnavailableException());
    public Task<NotificationPage?> GetInboxAsync(Guid a,int b,bool c,NotificationCursor? d,CancellationToken e)=>Fail<NotificationPage?>();
    public Task<CommerceWriteResult> MarkReadAsync(Guid a,Guid b,bool c,CancellationToken d)=>Fail<CommerceWriteResult>();
    public Task<NotificationPreferences?> GetPreferencesAsync(Guid a,CancellationToken b)=>Fail<NotificationPreferences?>();
    public Task<CommerceWriteResult> SavePreferencesAsync(Guid a,IReadOnlyList<NotificationPreference> b,CancellationToken c)=>Fail<CommerceWriteResult>();
}
