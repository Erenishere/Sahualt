using System.Text.Json;
using Npgsql;
using SahulatAI.Application.Features.Marketplace;

namespace SahulatAI.Infrastructure.Persistence;

public sealed partial class PostgresCommerceStore
{
    private sealed record Experience(OrderStatusEvent[] Events,OrderShipment? Shipment,OrderReview[] Reviews,DateTimeOffset? CollectedAt);
    private static async Task<Experience> ReadOrderExperienceAsync(NpgsqlConnection connection,NpgsqlTransaction? transaction,Guid order,CancellationToken token)
    {
        await using var command = new NpgsqlCommand("""
            SELECT COALESCE((SELECT jsonb_agg(jsonb_build_object('EventId',id,'Status',status,'OccurredAt',occurred_at,'Source',source)
                         ORDER BY occurred_at,id) FROM commerce.order_events WHERE order_id=@order),'[]'::jsonb)::text,
                   (SELECT jsonb_build_object('Courier',courier,'TrackingNumber',tracking_number,'UpdatedAt',updated_at)::text
                    FROM commerce.shipments WHERE order_id=@order),
                   COALESCE((SELECT jsonb_agg(jsonb_build_object('ReviewId',id,'ProductId',product_id,'Rating',rating,'Body',body,'CreatedAt',created_at)
                         ORDER BY created_at,id) FROM commerce.product_reviews WHERE order_id=@order),'[]'::jsonb)::text,
                   (SELECT max(occurred_at) FROM commerce.payment_events WHERE order_id=@order AND provider='cash_on_delivery' AND event_type='cod_collected')
            """,connection,transaction);
        command.Parameters.AddWithValue("order",order);
        await using var reader=await command.ExecuteReaderAsync(token);
        await reader.ReadAsync(token);
        return new(JsonSerializer.Deserialize<OrderStatusEvent[]>(reader.GetString(0))!,
            reader.IsDBNull(1)?null:JsonSerializer.Deserialize<OrderShipment>(reader.GetString(1)),
            JsonSerializer.Deserialize<OrderReview[]>(reader.GetString(2))!,reader.IsDBNull(3)?null:reader.GetFieldValue<DateTimeOffset>(3));
    }

    private sealed record ManagedOrder(string Status,string PaymentMethod,string PaymentStatus,decimal Total,string Currency);
    private static async Task<ManagedOrder?> LockManagedOrderAsync(NpgsqlConnection connection,NpgsqlTransaction transaction,Guid user,Guid vendor,Guid order,CancellationToken token)
    {
        await using var command=new NpgsqlCommand("""
            SELECT o.status,o.payment_method,o.payment_status,o.total,o.currency FROM commerce.orders o
            WHERE o.id=@order AND o.vendor_id=@vendor AND EXISTS(
              SELECT 1 FROM iam.users u JOIN iam.vendor_memberships m ON m.user_id=u.id JOIN catalog.vendors v ON v.id=m.vendor_id
              WHERE u.id=@user AND u.status='active' AND m.vendor_id=@vendor AND m.status='active'
                AND m.role IN ('owner','manager','staff') AND v.status='active') FOR UPDATE OF o
            """,connection,transaction);
        command.Parameters.AddWithValue("user",user);command.Parameters.AddWithValue("vendor",vendor);command.Parameters.AddWithValue("order",order);
        await using var reader=await command.ExecuteReaderAsync(token);
        return await reader.ReadAsync(token)?new(reader.GetString(0),reader.GetString(1),reader.GetString(2),reader.GetDecimal(3),reader.GetString(4)):null;
    }

    public async Task<CommerceWriteResult> SaveShipmentAsync(Guid user,Guid vendor,Guid order,SaveOrderShipment request,CancellationToken token)
    {
        await using var connection=await OrderDataSource.OpenConnectionAsync(token);
        await using var transaction=await connection.BeginTransactionAsync(token);
        var managed=await LockManagedOrderAsync(connection,transaction,user,vendor,order,token);
        if(managed is null)return CommerceWriteResult.NotFound;
        if(managed.Status is not ("confirmed" or "processing" or "shipped"))return CommerceWriteResult.InvalidTransition;
        DateTimeOffset? previous=null;
        await using(var read=new NpgsqlCommand("SELECT updated_at FROM commerce.shipments WHERE order_id=@order",connection,transaction))
        {
            read.Parameters.AddWithValue("order",order);await using var reader=await read.ExecuteReaderAsync(token);
            if(await reader.ReadAsync(token))previous=reader.GetFieldValue<DateTimeOffset>(0);
        }
        if(previous!=request.ExpectedUpdatedAt)return CommerceWriteResult.Conflict;
        await using(var save=new NpgsqlCommand("""
            INSERT INTO commerce.shipments(order_id,courier,tracking_number) VALUES(@order,@courier,@tracking)
            ON CONFLICT(order_id) DO UPDATE SET courier=EXCLUDED.courier,tracking_number=EXCLUDED.tracking_number,updated_at=clock_timestamp()
            """,connection,transaction))
        {
            save.Parameters.AddWithValue("order",order);save.Parameters.AddWithValue("courier",request.Courier);save.Parameters.AddWithValue("tracking",request.TrackingNumber);
            await save.ExecuteNonQueryAsync(token);
        }
        await WriteEventAsync(connection,transaction,user,vendor,order,"order","order.shipment_updated",token);
        await transaction.CommitAsync(token);return CommerceWriteResult.Updated;
    }

    public async Task<CommerceWriteResult> RecordCodCollectionAsync(Guid user,Guid vendor,Guid order,RecordCodCollection request,CancellationToken token)
    {
        await using var connection=await OrderDataSource.OpenConnectionAsync(token);
        await using var transaction=await connection.BeginTransactionAsync(token);
        var managed=await LockManagedOrderAsync(connection,transaction,user,vendor,order,token);
        if(managed is null)return CommerceWriteResult.NotFound;
        var reference=request.IdempotencyKey.ToString("D");
        await using(var read=new NpgsqlCommand("SELECT order_id FROM commerce.payment_events WHERE provider='cash_on_delivery' AND provider_event_id=@reference",connection,transaction))
        {
            read.Parameters.AddWithValue("reference",reference);
            if(await read.ExecuteScalarAsync(token) is Guid existing)return existing==order?CommerceWriteResult.Updated:CommerceWriteResult.Conflict;
        }
        if(managed.Status!="completed" || managed.PaymentMethod!="cash_on_delivery" || managed.PaymentStatus!="cod_due")return CommerceWriteResult.InvalidTransition;
        await using(var save=new NpgsqlCommand("""
            INSERT INTO commerce.payment_events(order_id,provider,provider_event_id,event_type,amount,currency,occurred_at)
            VALUES(@order,'cash_on_delivery',@reference,'cod_collected',@amount,@currency,now());
            UPDATE commerce.orders SET payment_status='paid',updated_at=now() WHERE id=@order;
            """,connection,transaction))
        {
            save.Parameters.AddWithValue("order",order);save.Parameters.AddWithValue("reference",reference);save.Parameters.AddWithValue("amount",managed.Total);save.Parameters.AddWithValue("currency",managed.Currency);
            try {await save.ExecuteNonQueryAsync(token);}
            catch(PostgresException error) when(error.SqlState==PostgresErrorCodes.UniqueViolation){return CommerceWriteResult.Conflict;}
        }
        await WriteEventAsync(connection,transaction,user,vendor,order,"order","order.cod_collected",token);
        await transaction.CommitAsync(token);return CommerceWriteResult.Updated;
    }

    public async Task<Guid?> FindReviewableOrderAsync(Guid userId, Guid productId, CancellationToken token)
    {
        await using var command = OrderDataSource.CreateCommand("""
            SELECT o.id FROM commerce.orders o
            WHERE o.customer_user_id=@user AND o.status='completed'
                AND EXISTS (SELECT 1 FROM commerce.order_items i WHERE i.order_id=o.id AND i.product_id=@product)
                AND NOT EXISTS (SELECT 1 FROM commerce.product_reviews r
                    WHERE r.order_id=o.id AND r.product_id=@product AND r.customer_user_id=@user)
                AND EXISTS (SELECT 1 FROM iam.users u JOIN iam.user_roles r ON r.user_id=u.id
                    WHERE u.id=@user AND u.status='active' AND r.role='customer' AND r.status='active')
            ORDER BY o.placed_at DESC,o.id DESC LIMIT 1
            """);
        command.Parameters.AddWithValue("user", userId);
        command.Parameters.AddWithValue("product", productId);
        return await command.ExecuteScalarAsync(token) as Guid?;
    }

    public async Task<CommerceWriteResult> SubmitReviewAsync(Guid user,Guid order,Guid item,SubmitOrderReview request,CancellationToken token)
    {
        await using var connection=await OrderDataSource.OpenConnectionAsync(token);
        await using var transaction=await connection.BeginTransactionAsync(token);
        Guid product,vendor;string status;
        await using(var read=new NpgsqlCommand("""
            SELECT i.product_id,o.vendor_id,o.status FROM commerce.orders o JOIN commerce.order_items i ON i.order_id=o.id
            WHERE o.id=@order AND i.id=@item AND o.customer_user_id=@user AND EXISTS(
              SELECT 1 FROM iam.users u JOIN iam.user_roles r ON r.user_id=u.id WHERE u.id=@user AND u.status='active' AND r.role='customer' AND r.status='active') FOR SHARE OF o
            """,connection,transaction))
        {
            read.Parameters.AddWithValue("order",order);read.Parameters.AddWithValue("item",item);read.Parameters.AddWithValue("user",user);
            await using var reader=await read.ExecuteReaderAsync(token);
            if(!await reader.ReadAsync(token))return CommerceWriteResult.NotFound;
            product=reader.GetGuid(0);vendor=reader.GetGuid(1);status=reader.GetString(2);
        }
        if(status!="completed")return CommerceWriteResult.InvalidTransition;
        Guid? review;
        await using(var save=new NpgsqlCommand("""
            INSERT INTO commerce.product_reviews(order_id,product_id,customer_user_id,rating,body) VALUES(@order,@product,@user,@rating,@body)
            ON CONFLICT(product_id,order_id,customer_user_id) DO NOTHING RETURNING id
            """,connection,transaction))
        {
            save.Parameters.AddWithValue("order",order);save.Parameters.AddWithValue("product",product);save.Parameters.AddWithValue("user",user);
            save.Parameters.AddWithValue("rating",request.Rating);save.Parameters.AddWithValue("body",request.Body ?? "");
            review=await save.ExecuteScalarAsync(token) as Guid?;
        }
        if(review is null)
        {
            await using var existing=new NpgsqlCommand("SELECT rating=@rating AND body=@body FROM commerce.product_reviews WHERE order_id=@order AND product_id=@product AND customer_user_id=@user",connection,transaction);
            existing.Parameters.AddWithValue("order",order);existing.Parameters.AddWithValue("product",product);existing.Parameters.AddWithValue("user",user);
            existing.Parameters.AddWithValue("rating",request.Rating);existing.Parameters.AddWithValue("body",request.Body ?? "");
            return await existing.ExecuteScalarAsync(token) is true?CommerceWriteResult.Updated:CommerceWriteResult.Conflict;
        }
        await WriteEventAsync(connection,transaction,user,vendor,review.Value,"review","review.submitted",token);
        await transaction.CommitAsync(token);return CommerceWriteResult.Updated;
    }
}
