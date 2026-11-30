using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Npgsql;
using SahulatAI.Application.Features.Marketplace;

namespace SahulatAI.Api.Controllers;

[ApiController,Authorize,Route("api/v1/account/notifications")]
public sealed class NotificationsController(INotificationStore notifications) : ControllerBase
{
    private static readonly HashSet<string> Types=["offer_created","offer_countered","offer_accepted","offer_rejected","offer_expired","order_confirmed","order_shipped","order_delivered","order_cancelled","low_stock"];

    [HttpGet]
    public Task<IActionResult> Get([FromQuery] int limit=20,[FromQuery] bool unreadOnly=false,[FromQuery] string? cursor=null,CancellationToken token=default)
    {
        if(limit is <1 or >100 || !NotificationCursor.TryDecode(cursor,out var decoded))return Task.FromResult<IActionResult>(BadRequest(new ProblemDetails{Title="Invalid notification limit or cursor.",Status=400}));
        return Invoke(async user=>{var result=await notifications.GetInboxAsync(user,limit,unreadOnly,decoded,token);return result is null?NotFound():Ok(result);});
    }

    [HttpPut("{id:guid}/read"),EnableRateLimiting("commerce-write"),RequestSizeLimit(1024)]
    public Task<IActionResult> MarkRead(Guid id,[FromBody] MarkNotificationRead request,CancellationToken token)=>
        Invoke(async user=>Result(await notifications.MarkReadAsync(user,id,request.Read,token)));

    [HttpGet("preferences")]
    public Task<IActionResult> Preferences(CancellationToken token)=>Invoke(async user=>
    {var result=await notifications.GetPreferencesAsync(user,token);return result is null?NotFound():Ok(result);});

    [HttpPut("preferences"),EnableRateLimiting("commerce-write"),RequestSizeLimit(8192)]
    public Task<IActionResult> SavePreferences([FromBody] SaveNotificationPreferences? request,CancellationToken token)
    {
        if(request?.Preferences is not {Count:>0 and <=10} preferences || preferences.Any(p=>p is null || !Types.Contains(p.EventType) || p.Channel!="in_app") || preferences.Select(p=>p.EventType).Distinct(StringComparer.Ordinal).Count()!=preferences.Count)
            return Task.FromResult<IActionResult>(BadRequest(new ProblemDetails{Title="Use one preference per supported event and the in_app channel.",Status=400}));
        return Invoke(async user=>Result(await notifications.SavePreferencesAsync(user,preferences,token)));
    }

    private IActionResult Result(CommerceWriteResult result)=>result==CommerceWriteResult.Updated?NoContent():NotFound();
    private async Task<IActionResult> Invoke(Func<Guid,Task<IActionResult>> action)
    {
        Response.Headers.CacheControl="no-store";
        if(!Guid.TryParse(User.FindFirst(ClaimTypes.NameIdentifier)?.Value,out var user))return Forbid();
        try{return await action(user);}
        catch(CommerceUnavailableException){return Unavailable();}
        catch(PostgresException error) when(error.SqlState is PostgresErrorCodes.UndefinedTable or PostgresErrorCodes.InsufficientPrivilege){return Unavailable();}
    }
    private ObjectResult Unavailable()=>StatusCode(503,new ProblemDetails{Title="Notifications are not enabled on this server yet.",Status=503});
}
