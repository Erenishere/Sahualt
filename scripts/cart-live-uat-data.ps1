param(
    [Parameter(Mandatory)][ValidateSet('Setup','Pause','Resume','OfferOwner','RecoveryToken','Cleanup')][string]$Mode,
    [Parameter(Mandatory)][string]$ManifestPath,
    [switch]$AllowActiveFixtureCleanup,
    [ValidatePattern('^[0-9a-f]{64}$')][string]$ResetTokenHash
)
$ErrorActionPreference='Stop'
if ($AllowActiveFixtureCleanup -and $Mode -ne 'Cleanup') { throw 'Active fixture recovery is cleanup-only' }
$cartRoot=Split-Path -Parent $PSScriptRoot
$cartManifestFull=[IO.Path]::GetFullPath($ManifestPath)
$cartScopeRoot=[IO.Path]::GetFullPath((Join-Path $cartRoot 'backend/obj/cart-live-uat'))
if (-not $cartManifestFull.StartsWith($cartScopeRoot+'\',[StringComparison]::OrdinalIgnoreCase)) { throw 'UAT manifest must be under backend/obj/cart-live-uat' }
$scope=Get-Content -LiteralPath $cartManifestFull -Raw | ConvertFrom-Json
if ($scope.runId -notmatch '^[0-9a-f]{32}$' -or $scope.users.Count -lt 1 -or $scope.users.Count -gt 2 -or ($Mode -ne 'Cleanup' -and $scope.users.Count -ne 2) -or $scope.fixtures.Count -ne 2) { throw 'Invalid UAT scope' }
if (($scope.fixtures | ForEach-Object { $_.number }) -join ',' -ne '1,2') { throw 'Unexpected fixture numbers' }
$userIds=@($scope.users | ForEach-Object { "'$([Guid]::Parse($_.userId))'::uuid" }) -join ','
$vendorIds=@($scope.fixtures | ForEach-Object { "'$([Guid]::Parse($_.vendorId))'::uuid" }) -join ','
$buyer=[Guid]::Parse($scope.users[0].userId)
$prefix='cart-live-uat-'+$scope.runId+'-'
$fixtureRows=@($scope.fixtures | ForEach-Object {
    "('$([Guid]::Parse($_.listingId))'::uuid,'$([Guid]::Parse($_.variantId))'::uuid,'$([Guid]::Parse($_.productId))'::uuid,'$([Guid]::Parse($_.vendorId))'::uuid)"
}) -join ','
$activeFixtureRecovery=if ($AllowActiveFixtureCleanup) { 'true' } else { 'false' }
$sql="BEGIN;`nCREATE TEMP TABLE uat_users ON COMMIT DROP AS SELECT id FROM iam.users WHERE id IN ($userIds) AND email LIKE '$prefix%@example.invalid';`n"
if ($Mode -eq 'Setup') {
    $sql+="SELECT count(*)=2 AS valid_scope FROM uat_users \gset`n\if :valid_scope`n\else`n\quit 4`n\endif`n"
    foreach ($fixture in $scope.fixtures) {
        $vendor=[Guid]::Parse($fixture.vendorId); $product=[Guid]::Parse($fixture.productId)
        $variant=[Guid]::Parse($fixture.variantId); $listing=[Guid]::Parse($fixture.listingId)
        $slug='cart-uat-'+$scope.runId+'-'+$fixture.number
        $sql+=@"
INSERT INTO catalog.vendors(id,display_name,slug,status,created_by_user_id,allow_customer_offers)
VALUES('$vendor','Cart UAT temporary store $($fixture.number)','$slug','active','$buyer',true);
INSERT INTO catalog.products(id,vendor_id,name,description,status,published_at)
VALUES('$product','$vendor','Cart UAT temporary kurta $($fixture.number)','Temporary local acceptance fixture; removed after verification.','published',now());
INSERT INTO catalog.product_variants(id,product_id,variant_code,status,is_default)
VALUES('$variant','$product','uat-medium','active',true);
INSERT INTO catalog.listings(id,variant_id,price,currency,availability,status,allow_customer_offers)
VALUES('$listing','$variant',1000,'PKR','in_stock','active',true);
INSERT INTO inventory.inventory_balances(listing_id,on_hand_quantity) VALUES('$listing',20);

"@
    }
} elseif ($Mode -eq 'RecoveryToken') {
    if([string]::IsNullOrWhiteSpace($ResetTokenHash)){throw 'A hashed temporary recovery token is required'}
    $sql+="SELECT iam.issue_password_reset(email,decode('$ResetTokenHash','hex')) IS NOT NULL AS issued FROM iam.users WHERE id='$buyer' AND id IN (SELECT id FROM uat_users);`n"
} elseif ($Mode -eq 'OfferOwner') {
    $vendor=[Guid]::Parse($scope.fixtures[0].vendorId)
    $sql+="INSERT INTO iam.vendor_memberships(vendor_id,user_id,role,status) SELECT id,'$buyer','owner','active' FROM catalog.vendors WHERE id='$vendor' AND created_by_user_id='$buyer' AND slug LIKE 'cart-uat-$($scope.runId)-%' ON CONFLICT(vendor_id,user_id) DO NOTHING;`n"
} elseif ($Mode -in @('Pause','Resume')) {
    $product=[Guid]::Parse($scope.fixtures[1].productId)
    $status=if ($Mode -eq 'Pause') { 'paused' } else { 'published' }
    $sql+="UPDATE catalog.products p SET status='$status' FROM catalog.vendors v WHERE p.id='$product' AND v.id=p.vendor_id AND v.id IN ($vendorIds) AND v.created_by_user_id IN (SELECT id FROM uat_users) AND v.slug LIKE 'cart-uat-$($scope.runId)-%';`n"
} else {
    $sql+=@"
CREATE TEMP TABLE uat_vendors ON COMMIT DROP AS SELECT id FROM catalog.vendors WHERE id IN ($vendorIds)
 AND created_by_user_id IN (SELECT id FROM uat_users) AND slug LIKE 'cart-uat-$($scope.runId)-%';
CREATE TEMP TABLE uat_orders ON COMMIT DROP AS SELECT id FROM commerce.orders WHERE customer_user_id IN (SELECT id FROM uat_users);
CREATE TEMP TABLE uat_offers ON COMMIT DROP AS SELECT id FROM commerce.offers WHERE customer_user_id IN (SELECT id FROM uat_users);
CREATE TEMP TABLE uat_reviews(id uuid) ON COMMIT DROP;
DO `$`$ BEGIN
 IF to_regclass('commerce.product_reviews') IS NOT NULL THEN
  EXECUTE 'INSERT INTO uat_reviews SELECT id FROM commerce.product_reviews WHERE order_id IN (SELECT id FROM uat_orders)';
 END IF;
END `$`$;
-- Recovery may discard active reservations only with their exact temporary
-- listing/balance, which are deleted in this same transaction. Real stock is excluded.
CREATE TEMP TABLE uat_fixture_listings ON COMMIT DROP AS
 SELECT l.id FROM (VALUES $fixtureRows) AS f(listing_id,variant_id,product_id,vendor_id)
 JOIN catalog.listings l ON l.id=f.listing_id AND l.variant_id=f.variant_id
 JOIN catalog.product_variants pv ON pv.id=f.variant_id AND pv.product_id=f.product_id
 JOIN catalog.products p ON p.id=f.product_id AND p.vendor_id=f.vendor_id
 JOIN uat_vendors v ON v.id=f.vendor_id;
SELECT NOT EXISTS(SELECT 1 FROM inventory.inventory_reservations r JOIN commerce.order_items i ON i.id=r.order_item_id WHERE i.order_id IN (SELECT id FROM uat_orders) AND r.status='active')
 OR ($activeFixtureRecovery AND NOT EXISTS(
   SELECT 1 FROM commerce.order_items i JOIN commerce.orders o ON o.id=i.order_id
   WHERE o.id IN (SELECT id FROM uat_orders) AND
    (i.listing_id NOT IN (SELECT id FROM uat_fixture_listings) OR o.vendor_id NOT IN (SELECT id FROM uat_vendors)))) AS reservations_released \gset
\if :reservations_released
\else
\echo 'Cancel the exact UAT orders through the API before cleanup.'
\quit 5
\endif
DELETE FROM integration.outbox_events WHERE aggregate_id IN (SELECT id FROM uat_orders UNION SELECT id FROM uat_offers UNION SELECT id FROM uat_users UNION SELECT id FROM uat_vendors UNION SELECT id FROM uat_reviews UNION SELECT id FROM uat_fixture_listings);
DELETE FROM audit.audit_log WHERE actor_user_id IN (SELECT id FROM uat_users);
DELETE FROM commerce.cart_checkout_attempts WHERE user_id IN (SELECT id FROM uat_users);
DELETE FROM commerce.cart_promotions WHERE user_id IN (SELECT id FROM uat_users);
DELETE FROM commerce.saved_products WHERE user_id IN (SELECT id FROM uat_users);
DELETE FROM commerce.cart_items WHERE user_id IN (SELECT id FROM uat_users);
DELETE FROM commerce.customer_carts WHERE user_id IN (SELECT id FROM uat_users);
DELETE FROM inventory.inventory_reservations WHERE order_item_id IN (SELECT id FROM commerce.order_items WHERE order_id IN (SELECT id FROM uat_orders));
DELETE FROM commerce.payment_events WHERE order_id IN (SELECT id FROM uat_orders);
DELETE FROM commerce.order_items WHERE order_id IN (SELECT id FROM uat_orders);
DELETE FROM commerce.orders WHERE id IN (SELECT id FROM uat_orders);
DELETE FROM commerce.offers WHERE id IN (SELECT id FROM uat_offers);
DELETE FROM inventory.inventory_balances WHERE listing_id IN (SELECT l.id FROM catalog.listings l JOIN catalog.product_variants pv ON pv.id=l.variant_id JOIN catalog.products p ON p.id=pv.product_id WHERE p.vendor_id IN (SELECT id FROM uat_vendors));
DELETE FROM catalog.listings WHERE variant_id IN (SELECT pv.id FROM catalog.product_variants pv JOIN catalog.products p ON p.id=pv.product_id WHERE p.vendor_id IN (SELECT id FROM uat_vendors));
DELETE FROM catalog.product_variants WHERE product_id IN (SELECT id FROM catalog.products WHERE vendor_id IN (SELECT id FROM uat_vendors));
DELETE FROM catalog.products WHERE vendor_id IN (SELECT id FROM uat_vendors);
DELETE FROM iam.vendor_memberships WHERE vendor_id IN (SELECT id FROM uat_vendors) AND user_id IN (SELECT id FROM uat_users);
DELETE FROM catalog.vendors WHERE id IN (SELECT id FROM uat_vendors);
DELETE FROM iam.customer_addresses WHERE user_id IN (SELECT id FROM uat_users);
DELETE FROM iam.customer_profiles WHERE user_id IN (SELECT id FROM uat_users);
DELETE FROM iam.user_roles WHERE user_id IN (SELECT id FROM uat_users);
DELETE FROM iam.users WHERE id IN (SELECT id FROM uat_users);
SELECT count(*)=0 AS users_clean FROM iam.users WHERE id IN ($userIds);
SELECT count(*)=0 AS vendors_clean FROM catalog.vendors WHERE id IN ($vendorIds);
"@
}
$sql+="`nCOMMIT;"
$oldPassword=[Environment]::GetEnvironmentVariable('PGPASSWORD','Process')
try {
    $line=Get-Content -LiteralPath (Join-Path $cartRoot 'ml-pipeline/.env') | Where-Object { $_ -match '^\s*DATABASE_URL\s*=' } | Select-Object -First 1
    $source=[uri](($line -replace '^\s*DATABASE_URL\s*=\s*','').Trim().Trim('"').Trim("'"))
    if ($source.Host -notin @('localhost','127.0.0.1','::1') -or $source.Port -ne 5432 -or $source.AbsolutePath -ne '/sahulat_ai_dev') { throw 'Unexpected UAT database target' }
    $credentials=$source.UserInfo.Split(':',2)
    $env:PGPASSWORD=[uri]::UnescapeDataString($credentials[1])
    $sql | & 'C:/Program Files/PostgreSQL/18/bin/psql.exe' -X -w -h 127.0.0.1 -p 5432 -U ([uri]::UnescapeDataString($credentials[0])) -d sahulat_ai_dev -v ON_ERROR_STOP=1
    if ($LASTEXITCODE -ne 0) { throw "Scoped UAT $Mode failed" }
    if ($Mode -eq 'Cleanup') {
        # psql can ignore the exit code in \quit. Verify committed cleanup,
        # including a guard that exited before COMMIT, rather than its exit code alone.
        $clean = & 'C:/Program Files/PostgreSQL/18/bin/psql.exe' -X -w -At -h 127.0.0.1 -p 5432 -U ([uri]::UnescapeDataString($credentials[0])) -d sahulat_ai_dev -v ON_ERROR_STOP=1 -c "SELECT NOT EXISTS(SELECT 1 FROM iam.users WHERE id IN ($userIds)) AND NOT EXISTS(SELECT 1 FROM catalog.vendors WHERE id IN ($vendorIds))"
        if ($LASTEXITCODE -ne 0 -or $clean.Trim() -ne 't') { throw 'Scoped UAT cleanup did not commit; inspect its exact manifest before retrying.' }
    }
} finally { [Environment]::SetEnvironmentVariable('PGPASSWORD',$oldPassword,'Process') }
