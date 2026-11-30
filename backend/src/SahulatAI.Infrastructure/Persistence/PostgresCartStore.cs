using System.Data;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Npgsql;
using NpgsqlTypes;
using SahulatAI.Application.Features.Marketplace;

namespace SahulatAI.Infrastructure.Persistence;

public sealed class PostgresCartStore(CommerceDataSource database, IPublicCatalogReader catalog) : ICartStore
{
    private sealed record StoredLine(Guid Id, Guid ListingId, Guid ProductId, Guid VendorId, string Name,
        string VendorName, string VendorSlug, int Quantity, Guid? OfferId);
    private sealed record SavedRow(Guid ProductId, string Name, Guid VendorId, string VendorName, string VendorSlug);
    private sealed record LineInstance(Guid Id, Guid ListingId, int Quantity);

    private static async Task<bool> CustomerAsync(NpgsqlConnection connection, Guid user, CancellationToken token)
    {
        await using var command = new NpgsqlCommand("""
            SELECT EXISTS (SELECT 1 FROM iam.users u JOIN iam.user_roles r ON r.user_id = u.id
              WHERE u.id = @user AND u.status = 'active' AND r.role = 'customer' AND r.status = 'active')
            """, connection);
        command.Parameters.AddWithValue("user", user);
        return await command.ExecuteScalarAsync(token) is true;
    }

    public async Task<CustomerCart?> GetAsync(Guid userId, CancellationToken token)
    {
        await using var connection = await database.DataSource.OpenConnectionAsync(token);
        if (!await CustomerAsync(connection, userId, token)) return null;
        await using var transaction = await connection.BeginTransactionAsync(token);
        var revision = await RevisionAsync(connection, transaction, userId, false, token);
        var stored = new List<StoredLine>();
        await using (var command = new NpgsqlCommand("""
            SELECT id, listing_id, product_id, vendor_id, product_name, vendor_name, vendor_slug, quantity, accepted_offer_id
            FROM commerce.cart_items WHERE user_id = @user ORDER BY created_at, listing_id
            """, connection, transaction))
        {
            command.Parameters.AddWithValue("user", userId);
            await using var reader = await command.ExecuteReaderAsync(token);
            while (await reader.ReadAsync(token)) stored.Add(new(reader.GetGuid(0), reader.GetGuid(1), reader.GetGuid(2), reader.GetGuid(3),
                reader.GetString(4), reader.GetString(5), reader.GetString(6), reader.GetInt32(7), reader.IsDBNull(8) ? null : reader.GetGuid(8)));
        }
        var promotions = new Dictionary<Guid, string>();
        await using (var command = new NpgsqlCommand("SELECT vendor_id, code FROM commerce.cart_promotions WHERE user_id = @user", connection, transaction))
        {
            command.Parameters.AddWithValue("user", userId);
            await using var reader = await command.ExecuteReaderAsync(token);
            while (await reader.ReadAsync(token)) promotions[reader.GetGuid(0)] = reader.GetString(1);
        }
        var savedRows = new List<SavedRow>();
        await using (var command = new NpgsqlCommand("SELECT product_id, product_name, vendor_id, vendor_name, vendor_slug FROM commerce.saved_products WHERE user_id = @user ORDER BY created_at", connection, transaction))
        {
            command.Parameters.AddWithValue("user", userId);
            await using var reader = await command.ExecuteReaderAsync(token);
            while (await reader.ReadAsync(token)) savedRows.Add(new(reader.GetGuid(0), reader.GetString(1), reader.GetGuid(2), reader.GetString(3), reader.GetString(4)));
        }
        await transaction.CommitAsync(token);
        var lines = new List<CartLine>();
        foreach (var row in stored) lines.Add(await ResolveAsync(connection, userId, row, token));
        var groups = await GroupsAsync(connection, userId, lines, promotions, token);
        var saved = new List<SavedCartProduct>();
        foreach (var row in savedRows)
        {
            var product = await catalog.GetAsync(row.ProductId, null, token);
            var listing = product?.Listings.Where(Eligible).Where(item => item.Currency == "PKR").OrderBy(item => item.Price).FirstOrDefault();
            saved.Add(new(row.ProductId, product?.Name ?? row.Name, row.VendorId, product?.VendorName ?? row.VendorName,
                product?.VendorSlug ?? row.VendorSlug, product?.PrimaryImageId, listing?.Price, listing is not null));
        }
        return new(revision, groups, saved);
    }

    public async Task<CustomerCart> PreviewAsync(IReadOnlyList<CartItemInput> items, CancellationToken token)
    {
        await using var connection = await database.DataSource.OpenConnectionAsync(token);
        var lines = new List<CartLine>();
        foreach (var item in items)
        {
            var row = await LookupAsync(connection, null, item, token);
            lines.Add(row is null ? new(item.ListingId, Guid.Empty, Guid.Empty, "Unavailable item", "Unavailable store", "", null, null,
                item.Quantity, null, null, null, "This item is no longer available.", null)
                : await ResolveAsync(connection, Guid.Empty, row, token));
        }
        return new(0, await GroupsAsync(connection, Guid.Empty, lines, new Dictionary<Guid, string>(), token), []);
    }

    private static bool Eligible(PublicListing line) => line.Availability == "in_stock" && line.AvailableStock is > 0 && line.Price > 0;

    private async Task<StoredLine?> LookupAsync(NpgsqlConnection connection, NpgsqlTransaction? transaction, CartItemInput input, CancellationToken token)
    {
        Guid productId, vendorId;
        await using (var command = new NpgsqlCommand("""
            SELECT p.id, p.vendor_id FROM catalog.listings l JOIN catalog.product_variants pv ON pv.id = l.variant_id
            JOIN catalog.products p ON p.id = pv.product_id WHERE l.id = @listing
            """, connection, transaction))
        {
            command.Parameters.AddWithValue("listing", input.ListingId);
            await using var reader = await command.ExecuteReaderAsync(token);
            if (!await reader.ReadAsync(token)) return null;
            productId = reader.GetGuid(0); vendorId = reader.GetGuid(1);
        }
        var product = await catalog.GetAsync(productId, input.ListingId, token);
        return new(Guid.Empty, input.ListingId, productId, vendorId, product?.Name ?? "Unavailable item",
            product?.VendorName ?? "Unavailable store", product?.VendorSlug ?? "", input.Quantity, input.AcceptedOfferId);
    }

    private async Task<CartLine> ResolveAsync(NpgsqlConnection connection, Guid userId, StoredLine row, CancellationToken token)
    {
        var product = await catalog.GetAsync(row.ProductId, row.ListingId, token);
        var listing = product?.Listings.FirstOrDefault(item => item.ListingId == row.ListingId);
        var unknown = row.VendorSlug.Length == 0 && product is null;
        var reason = product is null || listing is null ? "This product is no longer available. Remove it or try again later."
            : listing.Currency != "PKR" ? "This cart supports PKR listings only."
            : !Eligible(listing) ? "Stock is unavailable or unconfirmed."
            : listing.AvailableStock < row.Quantity ? $"Only {listing.AvailableStock} available. Reduce the quantity." : null;
        var price = listing?.Price;
        if (row.OfferId is Guid offerId)
        {
            await using var offer = new NpgsqlCommand("""
                SELECT COALESCE(counter_price, offered_price), status = 'accepted' AND expires_at > now()
                FROM commerce.offers WHERE id = @offer AND customer_user_id = @user AND listing_id = @listing
                """, connection);
            offer.Parameters.AddWithValue("offer", offerId); offer.Parameters.AddWithValue("user", userId); offer.Parameters.AddWithValue("listing", row.ListingId);
            await using var reader = await offer.ExecuteReaderAsync(token);
            if (!await reader.ReadAsync(token) || !reader.GetBoolean(1)) reason = "This agreed offer is no longer available. Use the listed price or remove the item.";
            else if (price is decimal current) price = Math.Min(current, reader.GetDecimal(0));
        }
        return new(row.ListingId, unknown ? Guid.Empty : row.ProductId, unknown ? Guid.Empty : row.VendorId,
            product?.Name ?? row.Name, product?.VendorName ?? row.VendorName, product?.VendorSlug ?? row.VendorSlug,
            listing is null ? null : string.Join(" · ", new[] { listing.Color, listing.Size, listing.VariantCode }.Where(value => !string.IsNullOrWhiteSpace(value))),
            product?.PrimaryImageId, row.Quantity, reason is null ? price : null, reason is null ? price * row.Quantity : null,
            listing?.AvailableStock, reason, row.OfferId, row.Id == Guid.Empty ? null : row.Id, listing?.Price);
    }

    private async Task<IReadOnlyList<CartGroup>> GroupsAsync(NpgsqlConnection connection, Guid user, IReadOnlyList<CartLine> lines,
        IReadOnlyDictionary<Guid, string> promotions, CancellationToken token)
    {
        var groups = new List<CartGroup>();
        foreach (var group in lines.GroupBy(line => line.VendorId))
        {
            var rows = group.ToArray(); var first = rows[0]; var offer = rows.FirstOrDefault(line => line.AcceptedOfferId is not null)?.AcceptedOfferId;
            CartPricing? pricing = null; string? error = rows.Any(line => line.BlockedReason is not null) ? "Resolve unavailable items before checking out this store." : null;
            if (error is null)
            {
                try
                {
                    var listed = rows.Select(line => new PricingLine(line.ListingId, line.ListedUnitPrice!.Value, line.Quantity)).ToArray();
                    var agreed = rows.Sum(line => (line.ListedUnitPrice!.Value - line.UnitPrice!.Value) * line.Quantity);
                    pricing = await PostgresCheckoutPricing.ComputeAsync(connection, null, user, group.Key, "PKR", listed, offer,
                        agreed, promotions.GetValueOrDefault(group.Key), token);
                }
                catch (CartConflictException problem) { error = problem.Message; }
            }
            groups.Add(new(group.Key, first.VendorName, first.VendorSlug, "PKR", rows, pricing, error, offer, promotions.GetValueOrDefault(group.Key)));
        }
        return groups;
    }

    public async Task<CheckoutQuote?> QuoteAsync(Guid userId, CheckoutQuoteRequest request, CancellationToken token)
    {
        await using var connection = await database.DataSource.OpenConnectionAsync(token);
        if (userId != Guid.Empty && !await CustomerAsync(connection, userId, token)) return null;
        var lines = new List<PricingLine>(); Guid? vendor = null; decimal agreedDiscount = 0;
        foreach (var item in request.Items)
        {
            var stored = await LookupAsync(connection, null, new(item.ListingId, item.Quantity), token);
            if (stored is null) return null;
            var product = await catalog.GetAsync(stored.ProductId, item.ListingId, token);
            var listing = product?.Listings.FirstOrDefault(line => line.ListingId == item.ListingId);
            if (listing is null || !Eligible(listing) || listing.Currency != "PKR" || listing.AvailableStock < item.Quantity ||
                vendor is Guid existing && existing != stored.VendorId) return null;
            vendor = stored.VendorId; lines.Add(new(item.ListingId, listing.Price, item.Quantity));
        }
        if (vendor is null) return null;
        if (request.AcceptedOfferId is Guid offerId)
        {
            await using var offer = new NpgsqlCommand("SELECT listing_id, COALESCE(counter_price, offered_price) FROM commerce.offers WHERE id = @offer AND customer_user_id = @user AND status = 'accepted' AND expires_at > now()", connection);
            offer.Parameters.AddWithValue("offer", offerId); offer.Parameters.AddWithValue("user", userId);
            await using var reader = await offer.ExecuteReaderAsync(token);
            if (!await reader.ReadAsync(token)) return null;
            var line = lines.FirstOrDefault(item => item.ListingId == reader.GetGuid(0));
            if (line is null) return null;
            agreedDiscount = CommerceRules.NegotiatedDiscount(line.Price, reader.GetDecimal(1), line.Quantity);
        }
        var pricing = await PostgresCheckoutPricing.ComputeAsync(connection, null, userId, vendor.Value, "PKR", lines,
            request.AcceptedOfferId, agreedDiscount, request.PromotionCode, token);
        return new(vendor.Value, "PKR", request.Items, request.AcceptedOfferId, pricing);
    }

    private static async Task<long> RevisionAsync(NpgsqlConnection connection, NpgsqlTransaction transaction, Guid user, bool write, CancellationToken token)
    {
        if (write)
        {
            await using var create = new NpgsqlCommand("INSERT INTO commerce.customer_carts(user_id) VALUES (@user) ON CONFLICT DO NOTHING", connection, transaction);
            create.Parameters.AddWithValue("user", user); await create.ExecuteNonQueryAsync(token);
        }
        await using var command = new NpgsqlCommand("SELECT revision FROM commerce.customer_carts WHERE user_id = @user FOR " + (write ? "UPDATE" : "SHARE"), connection, transaction);
        command.Parameters.AddWithValue("user", user); return await command.ExecuteScalarAsync(token) is long value ? value : 0;
    }

    private async Task<CartWriteResult> MutateAsync(Guid user, long? revision,
        Func<NpgsqlConnection, NpgsqlTransaction, Task<bool>> operation, CancellationToken token)
    {
        await using var connection = await database.DataSource.OpenConnectionAsync(token);
        if (!await CustomerAsync(connection, user, token)) return new(CartWriteStatus.Forbidden);
        await using var transaction = await connection.BeginTransactionAsync(token);
        var current = await RevisionAsync(connection, transaction, user, true, token);
        if (revision is long expected && expected != current) return new(CartWriteStatus.Conflict, "Your cart changed in another tab. Refresh and try again.");
        try
        {
            if (await operation(connection, transaction))
            {
                await using var cleanup = new NpgsqlCommand("DELETE FROM commerce.cart_promotions p WHERE p.user_id = @user AND NOT EXISTS(SELECT 1 FROM commerce.cart_items i WHERE i.user_id=p.user_id AND i.vendor_id=p.vendor_id)", connection, transaction);
                cleanup.Parameters.AddWithValue("user", user); await cleanup.ExecuteNonQueryAsync(token);
                await using var update = new NpgsqlCommand("UPDATE commerce.customer_carts SET revision = revision + 1, updated_at = now() WHERE user_id = @user", connection, transaction);
                update.Parameters.AddWithValue("user", user); await update.ExecuteNonQueryAsync(token);
            }
            await transaction.CommitAsync(token); return new(CartWriteStatus.Updated);
        }
        catch (CartConflictException error) { return new(CartWriteStatus.Conflict, error.Message); }
        catch (PostgresException error) when (error.SqlState == PostgresErrorCodes.UniqueViolation && error.ConstraintName == "uq_cart_one_offer_per_vendor")
        { return new(CartWriteStatus.Conflict, "Only one agreed offer can be included in a store order. Complete or remove the existing one first."); }
    }

    public Task<CartWriteResult> SetItemAsync(Guid user, ChangeCartItem request, CancellationToken token) =>
        MutateAsync(user, request.ExpectedRevision, async (connection, transaction) =>
            await UpsertAsync(connection, transaction, user, request.Item, false, token), token);

    public Task<CartWriteResult> MergeAsync(Guid user, MergeCartItems request, CancellationToken token) =>
        MutateAsync(user, null, async (connection, transaction) =>
        {
            var changed = false;
            foreach (var item in request.Items) changed |= await UpsertAsync(connection, transaction, user, item, true, token);
            return changed;
        }, token);

    private async Task<bool> UpsertAsync(NpgsqlConnection connection, NpgsqlTransaction transaction, Guid user,
        CartItemInput input, bool merge, CancellationToken token)
    {
        var row = await LookupAsync(connection, transaction, input, token) ?? throw new CartConflictException("A saved item no longer exists. Remove it from the guest cart and retry.");
        if (input.AcceptedOfferId is Guid offer)
        {
            await using var owned = new NpgsqlCommand("SELECT EXISTS(SELECT 1 FROM commerce.offers WHERE id = @offer AND customer_user_id = @user AND listing_id = @listing)", connection, transaction);
            owned.Parameters.AddWithValue("offer", offer); owned.Parameters.AddWithValue("user", user); owned.Parameters.AddWithValue("listing", input.ListingId);
            if (await owned.ExecuteScalarAsync(token) is not true) throw new CartConflictException("This offer is not available for your account.");
        }
        if (!merge)
        {
            var resolved = await ResolveAsync(connection, user, row, token);
            if (resolved.BlockedReason is not null) throw new CartConflictException(resolved.BlockedReason);
        }
        await using (var count = new NpgsqlCommand("SELECT count(*) >= @maximum AND NOT EXISTS(SELECT 1 FROM commerce.cart_items WHERE user_id = @user AND listing_id = @listing) FROM commerce.cart_items WHERE user_id = @user", connection, transaction))
        {
            count.Parameters.AddWithValue("user", user); count.Parameters.AddWithValue("listing", input.ListingId); count.Parameters.AddWithValue("maximum", CartRules.MaxLines);
            if (await count.ExecuteScalarAsync(token) is true) throw new CartConflictException($"Your cart supports up to {CartRules.MaxLines} different variants.");
        }
        await using var command = new NpgsqlCommand("""
            INSERT INTO commerce.cart_items(user_id, listing_id, product_id, vendor_id, product_name, vendor_name, vendor_slug, quantity, accepted_offer_id)
            VALUES(@user, @listing, @product, @vendor, @name, @vendor_name, @slug, @quantity, @offer)
            ON CONFLICT(user_id, listing_id) DO UPDATE SET
              quantity = CASE WHEN @merge THEN GREATEST(commerce.cart_items.quantity, EXCLUDED.quantity) ELSE EXCLUDED.quantity END,
              accepted_offer_id = CASE WHEN @reset_offer THEN NULL ELSE COALESCE(EXCLUDED.accepted_offer_id, commerce.cart_items.accepted_offer_id) END,
              product_name = CASE WHEN EXCLUDED.vendor_slug <> '' THEN EXCLUDED.product_name ELSE commerce.cart_items.product_name END,
              vendor_name = CASE WHEN EXCLUDED.vendor_slug <> '' THEN EXCLUDED.vendor_name ELSE commerce.cart_items.vendor_name END,
              vendor_slug = CASE WHEN EXCLUDED.vendor_slug <> '' THEN EXCLUDED.vendor_slug ELSE commerce.cart_items.vendor_slug END
            WHERE (@merge AND EXCLUDED.quantity > commerce.cart_items.quantity) OR NOT @merge
               OR EXCLUDED.accepted_offer_id IS NOT NULL AND EXCLUDED.accepted_offer_id IS DISTINCT FROM commerce.cart_items.accepted_offer_id
            """, connection, transaction);
        command.Parameters.AddWithValue("user", user); command.Parameters.AddWithValue("listing", row.ListingId);
        command.Parameters.AddWithValue("product", row.ProductId); command.Parameters.AddWithValue("vendor", row.VendorId);
        command.Parameters.AddWithValue("name", row.Name); command.Parameters.AddWithValue("vendor_name", row.VendorName); command.Parameters.AddWithValue("slug", row.VendorSlug);
        command.Parameters.AddWithValue("quantity", input.Quantity); command.Parameters.AddWithValue("merge", merge); command.Parameters.AddWithValue("reset_offer", input.UseListedPrice);
        command.Parameters.Add("offer", NpgsqlDbType.Uuid).Value = (object?)input.AcceptedOfferId ?? DBNull.Value;
        var changed = await command.ExecuteNonQueryAsync(token) > 0;
        await using var saved = new NpgsqlCommand("DELETE FROM commerce.saved_products WHERE user_id = @user AND product_id = @product", connection, transaction);
        saved.Parameters.AddWithValue("user", user); saved.Parameters.AddWithValue("product", row.ProductId);
        return await saved.ExecuteNonQueryAsync(token) > 0 || changed;
    }

    public Task<CartWriteResult> RemoveItemAsync(Guid user, Guid listing, long revision, CancellationToken token) =>
        MutateAsync(user, revision, async (connection, transaction) =>
        {
            await using var command = new NpgsqlCommand("DELETE FROM commerce.cart_items WHERE user_id = @user AND listing_id = @listing", connection, transaction);
            command.Parameters.AddWithValue("user", user); command.Parameters.AddWithValue("listing", listing);
            return await command.ExecuteNonQueryAsync(token) > 0;
        }, token);

    public async Task<CartWriteResult> SetPromotionAsync(Guid user, Guid vendor, ChangeCartPromotion request, CancellationToken token)
    {
        var cart = await GetAsync(user, token);
        if (cart is null) return new(CartWriteStatus.Forbidden);
        var group = cart.Groups.FirstOrDefault(group => group.VendorId == vendor);
        if (group is null) return new(CartWriteStatus.Conflict, "This store is no longer in your cart.");
        if (request.Code is not null)
        {
            try
            {
                var quote = await QuoteAsync(user, new(group.Lines.Select(line => new CheckoutItem(line.ListingId, line.Quantity)).ToArray(), group.AcceptedOfferId, request.Code), token);
                if (quote is null) return new(CartWriteStatus.Conflict, "Resolve unavailable items before applying a promo code.");
            }
            catch (CartConflictException error) { return new(CartWriteStatus.InvalidPromotion, error.Message); }
        }
        return await MutateAsync(user, request.ExpectedRevision, async (connection, transaction) =>
        {
            await using var command = new NpgsqlCommand(request.Code is null
                ? "DELETE FROM commerce.cart_promotions WHERE user_id = @user AND vendor_id = @vendor"
                : "INSERT INTO commerce.cart_promotions(user_id,vendor_id,code) VALUES(@user,@vendor,@code) ON CONFLICT(user_id,vendor_id) DO UPDATE SET code = EXCLUDED.code", connection, transaction);
            command.Parameters.AddWithValue("user", user); command.Parameters.AddWithValue("vendor", vendor);
            if (request.Code is not null) command.Parameters.AddWithValue("code", request.Code);
            return await command.ExecuteNonQueryAsync(token) > 0;
        }, token);
    }

    public Task<CartWriteResult> SaveForLaterAsync(Guid user, Guid listing, long revision, CancellationToken token) =>
        MutateAsync(user, revision, async (connection, transaction) =>
        {
            await using var command = new NpgsqlCommand("""
                INSERT INTO commerce.saved_products(user_id,product_id,product_name,vendor_id,vendor_name,vendor_slug)
                SELECT user_id,product_id,product_name,vendor_id,vendor_name,vendor_slug FROM commerce.cart_items
                WHERE user_id = @user AND listing_id = @listing AND vendor_slug <> ''
                ON CONFLICT(user_id,product_id) DO NOTHING;
                DELETE FROM commerce.cart_items WHERE user_id = @user AND listing_id = @listing AND vendor_slug <> '';
                """, connection, transaction);
            command.Parameters.AddWithValue("user", user); command.Parameters.AddWithValue("listing", listing);
            return await command.ExecuteNonQueryAsync(token) > 0;
        }, token);

    public Task<CartWriteResult> RemoveSavedAsync(Guid user, Guid product, long revision, CancellationToken token) =>
        MutateAsync(user, revision, async (connection, transaction) =>
        {
            await using var command = new NpgsqlCommand("DELETE FROM commerce.saved_products WHERE user_id = @user AND product_id = @product", connection, transaction);
            command.Parameters.AddWithValue("user", user); command.Parameters.AddWithValue("product", product);
            return await command.ExecuteNonQueryAsync(token) > 0;
        }, token);

    // Completion uses a persisted line-instance snapshot; a removed/re-added item cannot be consumed by an older order.
    public async Task<PlaceOrder?> PrepareCheckoutAsync(Guid user, CartCheckout request, CancellationToken token)
    {
        var inputHash = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(new { request.VendorId, request.ExpectedQuote, request.Delivery }))));
        await using var connection = await database.DataSource.OpenConnectionAsync(token);
        if (!await CustomerAsync(connection, user, token)) return null;
        await using (var read = new NpgsqlCommand("SELECT input_fingerprint, items::text, accepted_offer_id, promotion_code, expected_quote FROM commerce.cart_checkout_attempts WHERE user_id = @user AND idempotency_key = @key", connection))
        {
            read.Parameters.AddWithValue("user", user); read.Parameters.AddWithValue("key", request.IdempotencyKey);
            await using var reader = await read.ExecuteReaderAsync(token);
            if (await reader.ReadAsync(token))
            {
                if (reader.GetString(0) != inputHash) throw new IdempotencyConflictException();
                return new(request.IdempotencyKey, JsonSerializer.Deserialize<CheckoutItem[]>(reader.GetString(1))!, reader.IsDBNull(2) ? null : reader.GetGuid(2),
                    "cash_on_delivery", request.Delivery, reader.IsDBNull(3) ? null : reader.GetString(3), reader.GetString(4));
            }
        }
        var cart = await GetAsync(user, token);
        var group = cart?.Groups.FirstOrDefault(item => item.VendorId == request.VendorId);
        if (group?.Pricing is null || group.Pricing.Fingerprint != request.ExpectedQuote) throw new QuoteChangedException();
        await using var transaction = await connection.BeginTransactionAsync(token);
        var revision = await RevisionAsync(connection, transaction, user, true, token);
        if (revision != cart!.Revision) throw new QuoteChangedException();
        var items = group.Lines.Select(line => new CheckoutItem(line.ListingId, line.Quantity)).ToArray();
        var instances = group.Lines.Select(line => new LineInstance(line.CartItemId!.Value, line.ListingId, line.Quantity)).ToArray();
        await using var insert = new NpgsqlCommand("""
            INSERT INTO commerce.cart_checkout_attempts(user_id,idempotency_key,vendor_id,input_fingerprint,expected_quote,items,line_instances,accepted_offer_id,promotion_code)
            VALUES(@user,@key,@vendor,@input,@quote,@items::jsonb,@instances::jsonb,@offer,@promo)
            ON CONFLICT(user_id,idempotency_key) DO NOTHING
            """, connection, transaction);
        insert.Parameters.AddWithValue("user", user); insert.Parameters.AddWithValue("key", request.IdempotencyKey); insert.Parameters.AddWithValue("vendor", request.VendorId);
        insert.Parameters.AddWithValue("input", inputHash); insert.Parameters.AddWithValue("quote", request.ExpectedQuote);
        insert.Parameters.AddWithValue("items", JsonSerializer.Serialize(items)); insert.Parameters.AddWithValue("instances", JsonSerializer.Serialize(instances));
        insert.Parameters.Add("offer", NpgsqlDbType.Uuid).Value = (object?)group.AcceptedOfferId ?? DBNull.Value;
        insert.Parameters.Add("promo", NpgsqlDbType.Text).Value = (object?)group.Pricing.PromotionCode ?? DBNull.Value;
        await insert.ExecuteNonQueryAsync(token); await transaction.CommitAsync(token);
        return await PrepareCheckoutAsync(user, request, token);
    }

    public async Task CompleteCheckoutAsync(Guid user, Guid key, Guid orderId, CancellationToken token)
    {
        await using var connection = await database.DataSource.OpenConnectionAsync(token);
        if (!await CustomerAsync(connection, user, token)) return;
        await using var transaction = await connection.BeginTransactionAsync(token);
        await RevisionAsync(connection, transaction, user, true, token);
        LineInstance[] instances;
        await using (var command = new NpgsqlCommand("SELECT line_instances::text, order_id FROM commerce.cart_checkout_attempts WHERE user_id = @user AND idempotency_key = @key FOR UPDATE", connection, transaction))
        {
            command.Parameters.AddWithValue("user", user); command.Parameters.AddWithValue("key", key);
            await using var reader = await command.ExecuteReaderAsync(token);
            if (!await reader.ReadAsync(token) || !reader.IsDBNull(1)) return;
            instances = JsonSerializer.Deserialize<LineInstance[]>(reader.GetString(0))!;
        }
        foreach (var item in instances)
        {
            await using var command = new NpgsqlCommand("""
                DELETE FROM commerce.cart_items WHERE user_id = @user AND id = @id AND quantity <= @quantity;
                UPDATE commerce.cart_items SET quantity = quantity - @quantity WHERE user_id = @user AND id = @id AND quantity > @quantity;
                """, connection, transaction);
            command.Parameters.AddWithValue("user", user); command.Parameters.AddWithValue("id", item.Id); command.Parameters.AddWithValue("quantity", item.Quantity);
            await command.ExecuteNonQueryAsync(token);
        }
        await using var finish = new NpgsqlCommand("""
            UPDATE commerce.cart_checkout_attempts SET order_id = @order WHERE user_id = @user AND idempotency_key = @key;
            DELETE FROM commerce.cart_promotions p WHERE p.user_id = @user
              AND NOT EXISTS(SELECT 1 FROM commerce.cart_items i WHERE i.user_id=p.user_id AND i.vendor_id=p.vendor_id);
            UPDATE commerce.customer_carts SET revision = revision + 1, updated_at = now() WHERE user_id = @user
            """, connection, transaction);
        finish.Parameters.AddWithValue("order", orderId); finish.Parameters.AddWithValue("user", user); finish.Parameters.AddWithValue("key", key);
        await finish.ExecuteNonQueryAsync(token); await transaction.CommitAsync(token);
    }

}

public sealed class UnavailableCartStore : ICartStore
{
    private static Task<T> Unavailable<T>() => Task.FromException<T>(new CommerceUnavailableException());
    public Task<CustomerCart?> GetAsync(Guid user, CancellationToken token) => Unavailable<CustomerCart?>();
    public Task<CustomerCart> PreviewAsync(IReadOnlyList<CartItemInput> items, CancellationToken token) => Unavailable<CustomerCart>();
    public Task<CartWriteResult> SetItemAsync(Guid user, ChangeCartItem request, CancellationToken token) => Unavailable<CartWriteResult>();
    public Task<CartWriteResult> RemoveItemAsync(Guid user, Guid listing, long revision, CancellationToken token) => Unavailable<CartWriteResult>();
    public Task<CartWriteResult> MergeAsync(Guid user, MergeCartItems request, CancellationToken token) => Unavailable<CartWriteResult>();
    public Task<CartWriteResult> SetPromotionAsync(Guid user, Guid vendor, ChangeCartPromotion request, CancellationToken token) => Unavailable<CartWriteResult>();
    public Task<CheckoutQuote?> QuoteAsync(Guid user, CheckoutQuoteRequest request, CancellationToken token) => Unavailable<CheckoutQuote?>();
    public Task<CartWriteResult> SaveForLaterAsync(Guid user, Guid listing, long revision, CancellationToken token) => Unavailable<CartWriteResult>();
    public Task<CartWriteResult> RemoveSavedAsync(Guid user, Guid product, long revision, CancellationToken token) => Unavailable<CartWriteResult>();
    public Task<PlaceOrder?> PrepareCheckoutAsync(Guid user, CartCheckout request, CancellationToken token) => Unavailable<PlaceOrder?>();
    public Task CompleteCheckoutAsync(Guid user, Guid key, Guid order, CancellationToken token) => Unavailable<object>();
}
