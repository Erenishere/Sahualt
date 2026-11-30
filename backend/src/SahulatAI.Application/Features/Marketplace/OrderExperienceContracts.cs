namespace SahulatAI.Application.Features.Marketplace;

public sealed record OrderStatusEvent(Guid EventId,string Status,DateTimeOffset OccurredAt,string Source);
public sealed record OrderShipment(string Courier,string TrackingNumber,DateTimeOffset UpdatedAt);
public sealed record SaveOrderShipment(string Courier,string TrackingNumber,DateTimeOffset? ExpectedUpdatedAt = null);
public sealed record OrderReview(Guid ReviewId,Guid ProductId,int Rating,string Body,DateTimeOffset CreatedAt);
public sealed record SubmitOrderReview(int Rating,string? Body);
public sealed record RecordCodCollection(Guid IdempotencyKey);
