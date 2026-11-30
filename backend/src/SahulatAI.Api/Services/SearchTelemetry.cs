using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Npgsql;
using NpgsqlTypes;
using SahulatAI.Application.Features.Marketplace;
using SahulatAI.Infrastructure.Persistence;

namespace SahulatAI.Api.Services;

// Telemetry is deliberately best-effort: a missing writer or a failed insert must not
// make catalog discovery unavailable. No query text, audio or user identity is stored.
public sealed class SearchTelemetry(IServiceProvider services, ILogger<SearchTelemetry> logger)
{
    public async Task<Guid?> RecordAsync(string mode, bool hasQuery, bool hasImage, bool hasVoice,
        IReadOnlyList<Guid> products, CancellationToken cancellationToken)
    {
        var writer = services.GetService<CatalogWriterDataSource>();
        if (writer is null) return null;
        var id = Guid.NewGuid();
        try
        {
            await using var command = writer.DataSource.CreateCommand(
                "SELECT search.record_search_v1(@id,@mode,@text,@image,@voice,@products)");
            command.Parameters.AddWithValue("id", id);
            command.Parameters.AddWithValue("mode", mode);
            command.Parameters.AddWithValue("text", hasQuery);
            command.Parameters.AddWithValue("image", hasImage);
            command.Parameters.AddWithValue("voice", hasVoice);
            command.Parameters.Add("products", NpgsqlDbType.Array | NpgsqlDbType.Uuid).Value = products.ToArray();
            await command.ExecuteNonQueryAsync(cancellationToken);
            return id;
        }
        catch (Exception error) when (error is NpgsqlException or TimeoutException)
        {
            logger.LogWarning("Search telemetry could not be recorded ({ErrorType}).", error.GetType().Name);
            return null;
        }
    }

    public async Task RecordClickAsync(Guid searchId, Guid productId, CancellationToken cancellationToken)
    {
        var writer = services.GetService<CatalogWriterDataSource>();
        if (writer is null) return;
        try
        {
            await using var command = writer.DataSource.CreateCommand(
                "SELECT search.record_search_click_v1(@search_id,@product_id)");
            command.Parameters.AddWithValue("search_id", searchId);
            command.Parameters.AddWithValue("product_id", productId);
            await command.ExecuteNonQueryAsync(cancellationToken);
        }
        catch (Exception error) when (error is NpgsqlException or TimeoutException)
        {
            logger.LogWarning("Search click telemetry could not be recorded ({ErrorType}).", error.GetType().Name);
        }
    }
}

public sealed class SearchTelemetryFilter(SearchTelemetry telemetry) : IAsyncActionFilter
{
    public async Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
    {
        var executed = await next();
        if (executed.Result is not OkObjectResult result) return;
        var (mode, products, query, image, voice) = result.Value switch
        {
            PublicProductPage page => ("catalog", page.Items.Select(x => x.ProductId).ToArray(),
                HasText(context, "query"), false, HasFlag(context, "voice")),
            CatalogSearchPage page => (page.Mode switch
                { "semantic" => "semantic", "hybrid" => "hybrid", "image" => "image", _ => "keyword" },
                page.Items.Select(x => x.ProductId).ToArray(), !string.IsNullOrWhiteSpace(page.Query),
                page.Mode == "image", HasFlag(context, "voice")),
            FashionClipCatalogSearchPage page => (context.ActionDescriptor.RouteValues["action"] switch
                { "Text" => "fashionclip_text", "Image" => "fashionclip_image", _ => "fashionclip_multimodal" },
                page.Results.Select(x => x.Product.ProductId).ToArray(), !string.IsNullOrWhiteSpace(page.Query),
                HasFile(context, "image"), HasFile(context, "audio")),
            _ => ("", Array.Empty<Guid>(), false, false, false)
        };
        if (mode.Length == 0) return;
        var searchId = await telemetry.RecordAsync(mode, query, image, voice, products, context.HttpContext.RequestAborted);
        if (searchId is null) return;
        result.Value = result.Value switch
        {
            PublicProductPage page => page with { SearchId = searchId },
            CatalogSearchPage page => page with { SearchId = searchId },
            FashionClipCatalogSearchPage page => page with { SearchId = searchId },
            _ => result.Value
        };
        context.HttpContext.Response.Headers.CacheControl = "no-store";
    }

    private static bool HasText(ActionExecutingContext context, string key) =>
        context.ActionArguments.TryGetValue(key, out var value) && value is string text && !string.IsNullOrWhiteSpace(text);

    private static bool HasFile(ActionExecutingContext context, string key) =>
        context.ActionArguments.TryGetValue(key, out var value) && value is IFormFile;

    private static bool HasFlag(ActionExecutingContext context, string key) =>
        context.ActionArguments.TryGetValue(key, out var value) && value is true;
}
