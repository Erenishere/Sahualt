using Microsoft.AspNetCore.Mvc;
using SahulatAI.Api.Controllers;
using SahulatAI.Application.Features.Catalog;
using SahulatAI.Application.Features.Marketplace;

namespace SahulatAI.UnitTests;

public sealed class StorePlatformTests
{
    [Theory]
    [InlineData("owner", false)]
    [InlineData("admin", false)]
    [InlineData("manager", true)]
    [InlineData("staff", true)]
    [InlineData("viewer", true)]
    public void InvitationsCannotGrantOwnershipOrPlatformAccess(string role, bool expected) =>
        Assert.Equal(expected, VendorTeamRules.AssignableRole(role));

    [Theory]
    [InlineData("my-store", true)]
    [InlineData("store42", true)]
    [InlineData("../private", false)]
    [InlineData("store--name", false)]
    [InlineData("", false)]
    public void PublicStoreSlugsAreBounded(string slug, bool expected) =>
        Assert.Equal(expected, StoreRules.ValidSlug(slug));

    [Fact]
    public async Task EmptyStoreHasAnIndependentPublicIdentity()
    {
        var profile = new PublicStoreProfile(Guid.NewGuid(), "Empty store", "empty-store", null, false);
        var controller = new StoresController(new StoreReader(profile))
        { ControllerContext = new ControllerContext { HttpContext = new Microsoft.AspNetCore.Http.DefaultHttpContext() } };
        var result = Assert.IsType<OkObjectResult>(await controller.Get("empty-store", default));
        Assert.Equal(profile, result.Value);
    }

    [Fact]
    public async Task MissingOrUnavailableStoreReturns404()
    {
        var controller = new StoresController(new StoreReader(null))
        { ControllerContext = new ControllerContext { HttpContext = new Microsoft.AspNetCore.Http.DefaultHttpContext() } };
        Assert.IsType<NotFoundResult>(await controller.Get("unknown", default));
    }

    [Theory]
    [InlineData("published", "pause", true)]
    [InlineData("paused", "restore", true)]
    [InlineData("draft", "archive", true)]
    [InlineData("archived", "restore", false)]
    [InlineData("draft", "pause", false)]
    public void ProductLifecycleDoesNotBypassPublication(string status, string action, bool expected) =>
        Assert.Equal(expected, ProductLifecycle.Allows(status, action));

    private sealed class StoreReader(PublicStoreProfile? profile) : IPublicStoreReader
    {
        public Task<PublicStoreProfile?> GetAsync(string slug, CancellationToken cancellationToken) =>
            Task.FromResult(profile);
    }
}
