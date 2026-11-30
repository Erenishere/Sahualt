using System.Text.Json;

namespace SahulatAI.Application.Features.Marketplace;

public sealed record AccountNotification(Guid NotificationId,string Type,string Title,string Body,string TargetPath,
    DateTimeOffset OccurredAt,DateTimeOffset? ReadAt);
public sealed record NotificationPage(IReadOnlyList<AccountNotification> Items,string? NextCursor,int UnreadCount);
public sealed record NotificationPreference(string EventType,string Channel,bool Enabled);
public sealed record SaveNotificationPreferences(IReadOnlyList<NotificationPreference> Preferences);
public sealed record NotificationPreferences(IReadOnlyList<NotificationPreference> Preferences,IReadOnlyList<string> Channels);
public sealed record MarkNotificationRead(bool Read);
public sealed record FollowedStore(Guid VendorId,string DisplayName,string Slug,bool Available,DateTimeOffset FollowedAt);
public sealed class AccountConflictException(string message) : Exception(message);

public sealed record NotificationCursor(bool Read,DateTimeOffset OccurredAt,Guid Id)
{
    public string Encode() => Convert.ToBase64String(JsonSerializer.SerializeToUtf8Bytes(this)).TrimEnd('=').Replace('+','-').Replace('/','_');
    public static bool TryDecode(string? value,out NotificationCursor? cursor)
    {
        cursor=null;if(value is null)return true;if(value.Length is < 1 or > 256)return false;
        try
        {
            var text=value.Replace('-','+').Replace('_','/');text=text.PadRight((text.Length+3)/4*4,'=');
            cursor=JsonSerializer.Deserialize<NotificationCursor>(Convert.FromBase64String(text));
            return cursor is {Id:var id,OccurredAt:var at} && id!=Guid.Empty && at!=default;
        }
        catch(Exception error) when(error is FormatException or JsonException or ArgumentException){return false;}
    }
}

public interface INotificationStore
{
    Task<NotificationPage?> GetInboxAsync(Guid userId,int limit,bool unreadOnly,NotificationCursor? cursor,CancellationToken token);
    Task<CommerceWriteResult> MarkReadAsync(Guid userId,Guid notificationId,bool read,CancellationToken token);
    Task<NotificationPreferences?> GetPreferencesAsync(Guid userId,CancellationToken token);
    Task<CommerceWriteResult> SavePreferencesAsync(Guid userId,IReadOnlyList<NotificationPreference> preferences,CancellationToken token);
}
