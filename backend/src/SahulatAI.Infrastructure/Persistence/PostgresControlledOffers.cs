using System.Security.Cryptography;
using System.Text.Json;
using Npgsql;
using NpgsqlTypes;
using SahulatAI.Application.Features.Marketplace;

namespace SahulatAI.Infrastructure.Persistence;

public sealed partial class PostgresCommerceStore
{
    private const string OfferProjection = """
        o.id,o.public_offer_number,o.listing_id,o.product_id,p.name,o.vendor_id,v.display_name,
        o.listed_price,o.offered_price,o.counter_price,o.currency,o.status,o.customer_message,
        o.expires_at,o.created_at,o.updated_at,o.round_no,o.max_rounds,o.rule_id,o.rule_version,
        COALESCE((SELECT jsonb_agg(jsonb_build_object('EventId',e.id,'Actor',e.actor,'Action',e.action,
          'PreviousStatus',e.previous_status,'Status',e.status,'Amount',e.amount,'RoundNo',e.round_no,
          'OccurredAt',e.occurred_at,'Source',e.source) ORDER BY e.occurred_at,e.id)
          FROM commerce.offer_events e WHERE e.offer_id=o.id),'[]'::jsonb)::text
        """;
    private const string CustomerOfferScope = """
        o.customer_user_id=@user_id AND EXISTS(SELECT 1 FROM iam.users u JOIN iam.user_roles r ON r.user_id=u.id
         WHERE u.id=@user_id AND u.status='active' AND r.role='customer' AND r.status='active')
        """;
    private const string VendorOfferScope = """
        o.vendor_id=@vendor_id AND EXISTS(SELECT 1 FROM iam.users u JOIN iam.vendor_memberships m ON m.user_id=u.id
         JOIN catalog.vendors v ON v.id=m.vendor_id WHERE u.id=@user_id AND u.status='active'
          AND m.vendor_id=@vendor_id AND m.status='active' AND v.status='active'
          AND (NOT @write OR m.role IN ('owner','manager','staff')))
        """;

    public Task<IReadOnlyList<OfferRecord>> GetCustomerOffersAsync(Guid userId, string? status, int limit,
        CancellationToken token, Guid? before = null) => ReadOffersAsync(userId, null, status, limit, null, before, token);
    public async Task<OfferRecord?> GetCustomerOfferAsync(Guid userId, Guid offerId, CancellationToken token) =>
        (await ReadOffersAsync(userId, null, null, 1, offerId, null, token)).SingleOrDefault();
    public Task<IReadOnlyList<OfferRecord>> GetVendorOffersAsync(Guid userId, Guid vendorId, string? status,
        int limit, CancellationToken token, Guid? before = null) => ReadOffersAsync(userId, vendorId, status, limit, null, before, token);

    private static async Task SetOfferActorAsync(NpgsqlConnection connection, NpgsqlTransaction transaction, Guid userId, CancellationToken token)
    {
        await using var command = new NpgsqlCommand("SELECT set_config('sahulat.actor_id',@actor,true)", connection, transaction);
        command.Parameters.AddWithValue("actor", userId.ToString());
        await command.ExecuteNonQueryAsync(token);
    }

    public async Task<OfferRecord?> CreateOfferAsync(Guid userId, CreateOffer request, CancellationToken token)
    {
        await using var connection = await commerce.DataSource.OpenConnectionAsync(token);
        await using var transaction = await connection.BeginTransactionAsync(token);
        await SetOfferActorAsync(connection, transaction, userId, token);
        var fingerprint = Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(
            new { request.ListingId, request.OfferedPrice, request.Message })));
        if (request.IdempotencyKey is Guid key)
        {
            await using var guard = new NpgsqlCommand("SELECT pg_advisory_xact_lock(hashtextextended(@key,0))", connection, transaction);
            guard.Parameters.AddWithValue("key", $"offer:{userId}:{key}");
            await guard.ExecuteNonQueryAsync(token);
            await using var replay = new NpgsqlCommand($"SELECT o.id,o.idempotency_fingerprint FROM commerce.offers o WHERE {CustomerOfferScope} AND o.idempotency_key=@key", connection, transaction);
            replay.Parameters.AddWithValue("user_id", userId); replay.Parameters.AddWithValue("key", key);
            await using var reader = await replay.ExecuteReaderAsync(token);
            if (await reader.ReadAsync(token))
            {
                var id = reader.GetGuid(0); var matches = reader.GetString(1) == fingerprint;
                await reader.DisposeAsync();
                await transaction.CommitAsync(token);
                return matches ? await GetCustomerOfferAsync(userId, id, token) : null;
            }
        }
        // Product-scoped expiry and insert share a transaction and a uniqueness constraint.
        await using (var expire = new NpgsqlCommand($"""
            UPDATE commerce.offers o SET status='expired',updated_at=clock_timestamp()
            WHERE {CustomerOfferScope} AND o.status IN ('pending','countered','accepted') AND o.expires_at<=now()
            AND o.product_id=(SELECT pv.product_id FROM catalog.listings l JOIN catalog.product_variants pv ON pv.id=l.variant_id WHERE l.id=@listing)
            """, connection, transaction))
        {
            expire.Parameters.AddWithValue("user_id", userId); expire.Parameters.AddWithValue("listing", request.ListingId);
            await expire.ExecuteNonQueryAsync(token);
        }
        await using var create = new NpgsqlCommand("""
            INSERT INTO commerce.offers(customer_user_id,vendor_id,listing_id,currency,listed_price,offered_price,
              customer_message,expires_at,idempotency_key,idempotency_fingerprint)
            SELECT @user_id,p.vendor_id,l.id,l.currency,l.price,@price,@message,now()+interval '24 hours',@key,@fingerprint
            FROM catalog.listings l JOIN catalog.product_variants pv ON pv.id=l.variant_id JOIN catalog.products p ON p.id=pv.product_id
            JOIN catalog.vendors v ON v.id=p.vendor_id JOIN inventory.inventory_balances b ON b.listing_id=l.id
            WHERE l.id=@listing AND l.status='active' AND l.availability='in_stock' AND pv.status='active'
              AND p.status='published' AND v.status='active' AND l.price IS NOT NULL AND @price>0 AND @price<l.price
              AND l.allow_customer_offers AND v.allow_customer_offers AND b.on_hand_quantity>b.reserved_quantity
              AND v.created_by_user_id IS DISTINCT FROM @user_id
              AND NOT EXISTS(SELECT 1 FROM iam.vendor_memberships m WHERE m.vendor_id=v.id AND m.user_id=@user_id AND m.status='active')
              AND EXISTS(SELECT 1 FROM iam.users u JOIN iam.user_roles r ON r.user_id=u.id WHERE u.id=@user_id
                AND u.status='active' AND r.role='customer' AND r.status='active') RETURNING id
            """, connection, transaction);
        create.Parameters.AddWithValue("user_id", userId); create.Parameters.AddWithValue("listing", request.ListingId);
        create.Parameters.AddWithValue("price", request.OfferedPrice);
        create.Parameters.Add("message", NpgsqlDbType.Text).Value = (object?)request.Message ?? DBNull.Value;
        create.Parameters.Add("key", NpgsqlDbType.Uuid).Value = (object?)request.IdempotencyKey ?? DBNull.Value;
        create.Parameters.Add("fingerprint", NpgsqlDbType.Text).Value = request.IdempotencyKey is null ? DBNull.Value : fingerprint;
        Guid? created;
        try { created = await create.ExecuteScalarAsync(token) as Guid?; }
        catch (PostgresException error) when (error.SqlState == PostgresErrorCodes.UniqueViolation) { return null; }
        await transaction.CommitAsync(token);
        return created is Guid idCreated ? await GetCustomerOfferAsync(userId, idCreated, token) : null;
    }

    public Task<CommerceWriteResult> WithdrawOfferAsync(Guid userId, Guid offerId, CancellationToken token) =>
        ChangeOfferAsync(userId, null, offerId, "withdraw", null, null, token);
    public Task<CommerceWriteResult> AcceptCounterOfferAsync(Guid userId, Guid offerId, CancellationToken token,
        DateTimeOffset? expectedUpdatedAt = null) => ChangeOfferAsync(userId, null, offerId, "accept", null, expectedUpdatedAt, token);
    public Task<CommerceWriteResult> CounterOfferAsync(Guid userId, Guid offerId, BuyerCounterOffer request, CancellationToken token) =>
        ChangeOfferAsync(userId, null, offerId, "counter", request.Amount, request.ExpectedUpdatedAt, token);
    public Task<CommerceWriteResult> DecideOfferAsync(Guid userId, Guid vendorId, Guid offerId, VendorOfferDecision request, CancellationToken token) =>
        ChangeOfferAsync(userId, vendorId, offerId, request.Action, request.CounterPrice, request.ExpectedUpdatedAt, token);

    private async Task<CommerceWriteResult> ChangeOfferAsync(Guid userId, Guid? vendorId, Guid offerId, string action,
        decimal? amount, DateTimeOffset? expectedUpdatedAt, CancellationToken token)
    {
        await using var connection = await commerce.DataSource.OpenConnectionAsync(token);
        await using var transaction = await connection.BeginTransactionAsync(token);
        var scope = vendorId is null ? CustomerOfferScope : VendorOfferScope;
        await using var read = new NpgsqlCommand($"""
            SELECT o.status,o.offered_price,o.counter_price,o.listed_price,o.round_no,o.max_rounds,o.expires_at,o.updated_at
            FROM commerce.offers o WHERE o.id=@id AND {scope} FOR UPDATE OF o
            """, connection, transaction);
        read.Parameters.AddWithValue("id", offerId); read.Parameters.AddWithValue("user_id", userId);
        if (vendorId is Guid vendor) { read.Parameters.AddWithValue("vendor_id", vendor); read.Parameters.AddWithValue("write", true); }
        string status; decimal offered, listed; decimal? counter; int round, max; DateTimeOffset expires, updated;
        await using (var row = await read.ExecuteReaderAsync(token))
        {
            if (!await row.ReadAsync(token)) return CommerceWriteResult.NotFound;
            status = row.GetString(0); offered = row.GetDecimal(1); counter = row.IsDBNull(2) ? null : row.GetDecimal(2);
            listed = row.GetDecimal(3); round = row.GetInt32(4); max = row.GetInt32(5);
            expires = row.GetFieldValue<DateTimeOffset>(6); updated = row.GetFieldValue<DateTimeOffset>(7);
        }
        await SetOfferActorAsync(connection, transaction, userId, token);
        if (status is "pending" or "countered" or "accepted" && expires <= DateTimeOffset.UtcNow)
        {
            await using var expire = new NpgsqlCommand("UPDATE commerce.offers SET status='expired',updated_at=clock_timestamp() WHERE id=@id", connection, transaction);
            expire.Parameters.AddWithValue("id", offerId); await expire.ExecuteNonQueryAsync(token);
            await transaction.CommitAsync(token); return CommerceWriteResult.InvalidTransition;
        }
        if (expectedUpdatedAt is not null && updated != expectedUpdatedAt) return CommerceWriteResult.Conflict;
        string next;
        if (vendorId is null)
        {
            next = action switch
            {
                "withdraw" when status is "pending" or "countered" => "withdrawn",
                "accept" when status == "countered" => "accepted",
                "counter" when status == "countered" => "pending",
                _ => ""
            };
            if (action == "counter" && (amount is null || amount <= offered || amount >= counter)) return CommerceWriteResult.InvalidTransition;
        }
        else
        {
            next = action switch
            {
                "accept" when status == "pending" => "accepted",
                "counter" when status == "pending" => "countered",
                "reject" when status is "pending" or "countered" => "rejected",
                _ => ""
            };
            if (action == "counter" && (amount is null || amount <= offered || amount > listed)) return CommerceWriteResult.InvalidTransition;
        }
        if (next.Length == 0 || (action == "counter" && round >= max)) return CommerceWriteResult.InvalidTransition;
        await using var write = new NpgsqlCommand("""
            UPDATE commerce.offers SET status=@status,
              offered_price=CASE WHEN @buyer_counter THEN @amount ELSE offered_price END,
              counter_price=CASE WHEN @buyer_counter THEN NULL WHEN @vendor_counter THEN @amount ELSE counter_price END,
              accepted_at=CASE WHEN @status='accepted' THEN clock_timestamp() ELSE accepted_at END,updated_at=clock_timestamp()
            WHERE id=@id
            """, connection, transaction);
        write.Parameters.AddWithValue("id", offerId); write.Parameters.AddWithValue("status", next);
        write.Parameters.AddWithValue("buyer_counter", action == "counter" && vendorId is null);
        write.Parameters.AddWithValue("vendor_counter", action == "counter" && vendorId is not null);
        write.Parameters.Add("amount", NpgsqlDbType.Numeric).Value = (object?)amount ?? DBNull.Value;
        await write.ExecuteNonQueryAsync(token); await transaction.CommitAsync(token);
        return CommerceWriteResult.Updated;
    }

    private async Task<IReadOnlyList<OfferRecord>> ReadOffersAsync(Guid userId, Guid? vendorId, string? status, int limit,
        Guid? offerId, Guid? before, CancellationToken token)
    {
        var scope = vendorId is null ? CustomerOfferScope : VendorOfferScope;
        await using var connection = await commerce.DataSource.OpenConnectionAsync(token);
        // Scope precedes maintenance: denied tenant/viewer writes cannot expire somebody else's offers.
        await using (var expire = new NpgsqlCommand($"UPDATE commerce.offers o SET status='expired',updated_at=clock_timestamp() WHERE {scope} AND o.status IN ('pending','countered','accepted') AND o.expires_at<=now()", connection))
        {
            expire.Parameters.AddWithValue("user_id", userId);
            if (vendorId is Guid v) { expire.Parameters.AddWithValue("vendor_id", v); expire.Parameters.AddWithValue("write", false); }
            await expire.ExecuteNonQueryAsync(token);
        }
        await using var command = new NpgsqlCommand($"""
            SELECT {OfferProjection} FROM commerce.offers o JOIN catalog.products p ON p.id=o.product_id JOIN catalog.vendors v ON v.id=o.vendor_id
            WHERE {scope} AND (@id IS NULL OR o.id=@id) AND (@status IS NULL OR o.status=@status)
              AND (@before IS NULL OR (o.created_at,o.id)<(SELECT b.created_at,b.id FROM commerce.offers b
                WHERE b.id=@before AND ((@vendor IS NULL AND b.customer_user_id=@user_id) OR b.vendor_id=@vendor)))
            ORDER BY o.created_at DESC,o.id DESC LIMIT @limit
            """, connection);
        command.Parameters.AddWithValue("user_id", userId); command.Parameters.AddWithValue("limit", limit);
        command.Parameters.Add("vendor", NpgsqlDbType.Uuid).Value = (object?)vendorId ?? DBNull.Value;
        if (vendorId is Guid vendor) { command.Parameters.AddWithValue("vendor_id", vendor); command.Parameters.AddWithValue("write", false); }
        command.Parameters.Add("id", NpgsqlDbType.Uuid).Value = (object?)offerId ?? DBNull.Value;
        command.Parameters.Add("before", NpgsqlDbType.Uuid).Value = (object?)before ?? DBNull.Value;
        command.Parameters.Add("status", NpgsqlDbType.Text).Value = (object?)status ?? DBNull.Value;
        await using var reader = await command.ExecuteReaderAsync(token);
        var rows = new List<OfferRecord>();
        while (await reader.ReadAsync(token)) rows.Add(new(reader.GetGuid(0), reader.GetString(1), reader.GetGuid(2), reader.GetGuid(3), reader.GetString(4), reader.GetGuid(5), reader.GetString(6),
            reader.GetDecimal(7), reader.GetDecimal(8), reader.IsDBNull(9) ? null : reader.GetDecimal(9), reader.GetString(10), reader.GetString(11), reader.IsDBNull(12) ? null : reader.GetString(12),
            reader.GetFieldValue<DateTimeOffset>(13), reader.GetFieldValue<DateTimeOffset>(14), reader.GetFieldValue<DateTimeOffset>(15), reader.GetInt32(16), reader.GetInt32(17),
            reader.IsDBNull(18) ? null : reader.GetGuid(18), reader.IsDBNull(19) ? null : reader.GetInt32(19), JsonSerializer.Deserialize<OfferEvent[]>(reader.GetString(20))));
        return rows;
    }

    public async Task<VendorOfferRules?> GetOfferRulesAsync(Guid userId, Guid vendorId, CancellationToken token)
    {
        await using var command = commerce.DataSource.CreateCommand("""
            SELECT r.id,COALESCE(r.version,0),r.floor_price,r.auto_accept_price,r.valid_from,policy.max_rounds
            FROM commerce.offer_policy policy LEFT JOIN LATERAL(SELECT * FROM commerce.offer_rules WHERE vendor_id=@vendor ORDER BY version DESC LIMIT 1) r ON true
            WHERE EXISTS(SELECT 1 FROM iam.users u JOIN iam.vendor_memberships m ON m.user_id=u.id JOIN catalog.vendors v ON v.id=m.vendor_id
              WHERE u.id=@user AND u.status='active' AND m.vendor_id=@vendor AND m.status='active' AND m.role IN ('owner','manager') AND v.status='active')
            """);
        command.Parameters.AddWithValue("user", userId); command.Parameters.AddWithValue("vendor", vendorId);
        await using var reader = await command.ExecuteReaderAsync(token);
        return await reader.ReadAsync(token) ? new(reader.IsDBNull(0) ? null : reader.GetGuid(0), reader.GetInt32(1), reader.IsDBNull(2) ? null : reader.GetDecimal(2),
            reader.IsDBNull(3) ? null : reader.GetDecimal(3), "PKR", reader.IsDBNull(4) ? null : reader.GetFieldValue<DateTimeOffset>(4), reader.GetInt32(5)) : null;
    }

    public async Task<CommerceWriteResult> SaveOfferRulesAsync(Guid userId, Guid vendorId, SaveOfferRules request, CancellationToken token)
    {
        if (await GetOfferRulesAsync(userId, vendorId, token) is null) return CommerceWriteResult.NotFound;
        await using var connection = await commerce.DataSource.OpenConnectionAsync(token);
        await using var transaction = await connection.BeginTransactionAsync(token);
        await using (var guard = new NpgsqlCommand("SELECT pg_advisory_xact_lock(hashtextextended(@key,0))", connection, transaction))
        { guard.Parameters.AddWithValue("key", $"offer-rules:{vendorId}"); await guard.ExecuteNonQueryAsync(token); }
        await using var write = new NpgsqlCommand("""
            INSERT INTO commerce.offer_rules(vendor_id,version,floor_price,auto_accept_price,created_by_user_id)
            SELECT @vendor,@version+1,@floor,@auto,@user WHERE @version=(SELECT COALESCE(max(version),0) FROM commerce.offer_rules WHERE vendor_id=@vendor)
              AND EXISTS(SELECT 1 FROM iam.users u JOIN iam.vendor_memberships m ON m.user_id=u.id JOIN catalog.vendors v ON v.id=m.vendor_id
                WHERE u.id=@user AND u.status='active' AND m.vendor_id=@vendor AND m.status='active' AND m.role IN ('owner','manager') AND v.status='active') RETURNING id
            """, connection, transaction);
        write.Parameters.AddWithValue("vendor", vendorId); write.Parameters.AddWithValue("user", userId); write.Parameters.AddWithValue("version", request.ExpectedVersion);
        write.Parameters.Add("floor", NpgsqlDbType.Numeric).Value = (object?)request.FloorPrice ?? DBNull.Value;
        write.Parameters.Add("auto", NpgsqlDbType.Numeric).Value = (object?)request.AutoAcceptPrice ?? DBNull.Value;
        if (await write.ExecuteScalarAsync(token) is not Guid) return CommerceWriteResult.Conflict;
        await WriteEventAsync(connection, transaction, userId, vendorId, vendorId, "vendor", "offer.rules_versioned", token);
        await transaction.CommitAsync(token); return CommerceWriteResult.Updated;
    }
}
