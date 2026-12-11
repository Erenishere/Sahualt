namespace SahulatAI.Application.Features.Catalog;

public sealed record SetProductCategory(Guid CategoryId, string? Name = null, string? Description = null);

public interface IProductCategoryWriter
{
    Task<bool> SetAsync(Guid userId, Guid vendorId, Guid productId, SetProductCategory request,
        CancellationToken cancellationToken);
}
