namespace SahulatAI.Application.Features.Marketplace;

public sealed record OfferEvent(Guid EventId, string Actor, string Action, string? PreviousStatus,
    string Status, decimal Amount, int RoundNo, DateTimeOffset OccurredAt, string Source);
public sealed record BuyerCounterOffer(decimal Amount, DateTimeOffset ExpectedUpdatedAt);
public sealed record VendorOfferRules(Guid? RuleId, int Version, decimal? FloorPrice, decimal? AutoAcceptPrice,
    string Currency, DateTimeOffset? ValidFrom, int MaxRounds);
public sealed record SaveOfferRules(int ExpectedVersion, decimal? FloorPrice, decimal? AutoAcceptPrice);
