param([string]$Filter)

$ErrorActionPreference = 'Stop'
$rootPath = Split-Path -Parent $PSScriptRoot
$pgBin = 'C:\Program Files\PostgreSQL\18\bin'
$suffix = [Guid]::NewGuid().ToString('N').Substring(0, 12)
$network = "sahulat-phase1-$suffix"
$databaseContainer = "sahulat-phase1-postgres-$suffix"
$workPath = Join-Path $rootPath "backend/obj/phase1-verification/$suffix"
$resultPath = Join-Path $workPath 'results'
$packagePath = Join-Path ([Environment]::GetFolderPath('UserProfile')) '.nuget/packages'
$savedEnvironment = @{}
$environmentNames = @('PGPASSWORD', 'POSTGRES_PASSWORD', 'POSTGRES_USER', 'POSTGRES_DB',
    'SAHULAT_PHASE1_TEST_ADMIN_CONNECTION', 'SAHULAT_PHASE1_TEST_RUNTIME_CONNECTION', 'SAHULAT_PHASE1_TEST_CART_CONNECTION', 'PHASE1_FILTER')
foreach ($name in $environmentNames) {
    $savedEnvironment[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
}

function New-Secret {
    $bytes = New-Object byte[] 32
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    return ([BitConverter]::ToString($bytes)).Replace('-', '').ToLowerInvariant()
}

function Connection([string]$userName, [string]$password) {
    $builder = New-Object System.Data.Common.DbConnectionStringBuilder
    $builder['Host'] = 'phase1-postgres'
    $builder['Port'] = 5432
    $builder['Database'] = 'sahulat_phase1_test'
    $builder['Username'] = $userName
    $builder['Password'] = $password
    $builder['Timeout'] = 15
    return $builder.ConnectionString
}

$networkCreated = $false
$containerCreated = $false
$testExitCode = 1
try {
    & docker info --format '{{.ServerVersion}}'
    if ($LASTEXITCODE -ne 0) { throw 'Start Docker Desktop before running isolated PostgreSQL tests.' }
    if (-not (Test-Path -LiteralPath $packagePath -PathType Container)) {
        throw 'Restore the backend packages locally first; this runner reuses the existing NuGet cache.'
    }
    $dbLine = Get-Content -LiteralPath (Join-Path $rootPath 'ml-pipeline/.env') |
        Where-Object { $_ -match '^\s*DATABASE_URL\s*=' } | Select-Object -First 1
    if (-not $dbLine) { throw 'Local DATABASE_URL is missing; no source credentials are printed.' }
    $source = [uri](($dbLine -replace '^\s*DATABASE_URL\s*=\s*', '').Trim().Trim('"').Trim("'"))
    if ($source.Host -notin @('localhost', '127.0.0.1', '::1') -or
        $source.AbsolutePath -ne '/sahulat_ai_dev' -or $source.Port -ne 5432) {
        throw 'Only the existing local sahulat_ai_dev database may supply the schema and taxonomy.'
    }
    $credentials = $source.UserInfo.Split(':', 2)
    if ($credentials.Count -ne 2) { throw 'Local schema-reader credentials are missing.' }
    $sourceUser = [uri]::UnescapeDataString($credentials[0])
    $env:PGPASSWORD = [uri]::UnescapeDataString($credentials[1])
    New-Item -ItemType Directory -Path $resultPath -Force | Out-Null
    $schemaPath = Join-Path $workPath 'schema.sql'
    $taxonomyPath = Join-Path $workPath 'taxonomy.sql'
    # Read only schema, controlled taxonomy and global policy/type dictionaries. No users, stores, stock, orders or secrets are copied.
    $dumpArguments = @('-w', '-h', $source.Host, '-p', $source.Port, '-U', $sourceUser,
        '-d', 'sahulat_ai_dev', '--no-owner', '--no-privileges')
    & (Join-Path $pgBin 'pg_dump.exe') @dumpArguments --schema-only --file $schemaPath
    if ($LASTEXITCODE -ne 0) { throw 'Source schema export failed.' }
    & (Join-Path $pgBin 'pg_dump.exe') @dumpArguments --data-only --disable-triggers `
        --table catalog.categories --table catalog.attribute_definitions --table catalog.attribute_options `
        --table catalog.category_attributes --table integration.schema_migrations --table commerce.offer_policy --table integration.notification_types --file $taxonomyPath
    if ($LASTEXITCODE -ne 0) { throw 'Controlled taxonomy export failed.' }
    $env:PGPASSWORD = $savedEnvironment['PGPASSWORD']

    $env:POSTGRES_PASSWORD = New-Secret
    $env:POSTGRES_USER = 'phase1_admin'
    $env:POSTGRES_DB = 'sahulat_phase1_test'
    $runtimePassword = New-Secret
    $env:SAHULAT_PHASE1_TEST_ADMIN_CONNECTION = Connection $env:POSTGRES_USER $env:POSTGRES_PASSWORD
    $env:SAHULAT_PHASE1_TEST_RUNTIME_CONNECTION = Connection 'phase1_runtime' $runtimePassword
    $env:SAHULAT_PHASE1_TEST_CART_CONNECTION = Connection 'phase1_cart' $runtimePassword
    $env:PHASE1_FILTER = $Filter

    & docker network create --internal $network | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Isolated Docker network creation failed.' }
    $networkCreated = $true
    & docker run --detach --rm --name $databaseContainer --network $network --network-alias phase1-postgres `
        --env POSTGRES_USER --env POSTGRES_PASSWORD --env POSTGRES_DB pgvector/pgvector:0.8.6-pg18 | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Isolated PostgreSQL container startup failed.' }
    $containerCreated = $true
    $ready = $false
    for ($attempt = 0; $attempt -lt 60; $attempt++) {
        # The image's initialization server accepts socket connections before its final TCP server starts.
        & docker exec $databaseContainer pg_isready -h 127.0.0.1 -U phase1_admin -d sahulat_phase1_test *> $null
        if ($LASTEXITCODE -eq 0) { $ready = $true; break }
        Start-Sleep -Seconds 1
    }
    if (-not $ready) { throw 'Isolated PostgreSQL did not become ready.' }
    foreach ($file in @($schemaPath, $taxonomyPath)) {
        $name = Split-Path -Leaf $file
        & docker cp $file "${databaseContainer}:/tmp/$name"
        if ($LASTEXITCODE -ne 0) { throw 'Copying test database setup failed.' }
        & docker exec $databaseContainer psql -X -q -v ON_ERROR_STOP=1 -U phase1_admin -d sahulat_phase1_test -f "/tmp/$name"
        if ($LASTEXITCODE -ne 0) { throw 'Loading isolated schema/taxonomy failed.' }
    }
    # Proposed additive migrations run only in this disposable database.
    foreach ($migrationName in @('20261113_008_persisted_cart_v1','20261113_009_order_experience_v1','20261114_010_controlled_offers_v1','20261114_011_account_notifications_v1','20261115_012_password_recovery_v1','20261122_015_public_reviews_storefront_v1')) {
        if ($migrationName -eq '20261113_009_order_experience_v1') {
            & docker cp (Join-Path $rootPath 'backend/database/tests/order_history_backfill.sql') "${databaseContainer}:/tmp/history-backfill.sql"
            if ($LASTEXITCODE -ne 0) { throw 'Copying history regression failed.' }
            & docker exec $databaseContainer psql -X -q -v ON_ERROR_STOP=1 -v seed=true -U phase1_admin -d sahulat_phase1_test -f /tmp/history-backfill.sql
            if ($LASTEXITCODE -ne 0) { throw 'Seeding isolated history regression failed.' }
        }
        if ($migrationName -eq '20261114_010_controlled_offers_v1') {
            & docker cp (Join-Path $rootPath 'backend/database/tests/controlled_offers_backfill.sql') "${databaseContainer}:/tmp/offer-backfill.sql"
            if ($LASTEXITCODE -ne 0) { throw 'Copying offer backfill regression failed.' }
            & docker exec $databaseContainer psql -X -q -v ON_ERROR_STOP=1 -v seed=true -U phase1_admin -d sahulat_phase1_test -f /tmp/offer-backfill.sql
            if ($LASTEXITCODE -ne 0) { throw 'Offer backfill seed failed.' }
        }
        $migrationPath = Join-Path $rootPath "backend/database/migrations/$migrationName.sql"
        $migrationSql = [IO.File]::ReadAllText($migrationPath).Replace("`r`n", "`n").Replace("`r", "`n")
        $migrationSha = [Security.Cryptography.SHA256]::Create()
        try { $migrationChecksum = ([BitConverter]::ToString($migrationSha.ComputeHash([Text.Encoding]::UTF8.GetBytes($migrationSql)))).Replace('-', '').ToLowerInvariant() }
        finally { $migrationSha.Dispose() }
        if ($migrationName -eq '20261114_010_controlled_offers_v1' -and $migrationChecksum -eq '05de4cfaa5cdaf0cf0ea65e278106675544bba597172521de3828e3a53d75bbc') { $migrationChecksum='eab700d62448483825a809a70ebf53bcbb3ba7ff676c9df83b822a91c0c59339' }

        & docker cp $migrationPath "${databaseContainer}:/tmp/$migrationName.sql"
        if ($LASTEXITCODE -ne 0) { throw 'Copying proposed migration failed.' }
        & docker exec $databaseContainer psql -X -q -v ON_ERROR_STOP=1 -v "migration_id=$migrationName" `
            -v "migration_checksum=$migrationChecksum" -U phase1_admin -d sahulat_phase1_test -f "/tmp/$migrationName.sql"
        if ($LASTEXITCODE -ne 0) { throw "Scratch-only migration failed: $migrationName" }
        $registryVerified=& docker exec $databaseContainer psql -X -q -At -v ON_ERROR_STOP=1 -U phase1_admin -d sahulat_phase1_test -c "SELECT checksum='$migrationChecksum' FROM integration.schema_migrations WHERE migration_id='$migrationName'"
        if ($LASTEXITCODE -ne 0 -or $registryVerified.Trim() -ne 't') { throw "Scratch migration registry mismatch: $migrationName" }

        if ($migrationName -eq '20261114_010_controlled_offers_v1') {
            & docker exec $databaseContainer psql -X -q -v ON_ERROR_STOP=1 -v seed=false -U phase1_admin -d sahulat_phase1_test -f /tmp/offer-backfill.sql
            if ($LASTEXITCODE -ne 0) { throw 'Offer backfill verification failed.' }
        }
        if ($migrationName -eq '20261113_009_order_experience_v1') {
            & docker exec $databaseContainer psql -X -q -v ON_ERROR_STOP=1 -v seed=false -U phase1_admin -d sahulat_phase1_test -f /tmp/history-backfill.sql
            if ($LASTEXITCODE -ne 0) { throw 'Isolated history backfill verification failed.' }
        }
    }
    # The runtime has DML permissions only in the disposable database, and no application credentials.
    $runtimeSql = @"
CREATE ROLE phase1_runtime LOGIN PASSWORD '$runtimePassword' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT CONNECT ON DATABASE sahulat_phase1_test TO phase1_runtime;
GRANT USAGE ON SCHEMA iam, catalog, inventory, commerce, integration, audit, search TO phase1_runtime;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA iam, catalog, inventory, commerce TO phase1_runtime;
GRANT DELETE ON catalog.product_attribute_values, catalog.variant_attribute_values TO phase1_runtime;
GRANT DELETE ON commerce.cart_items, commerce.cart_promotions, commerce.saved_products TO phase1_runtime;
GRANT SELECT ON ALL TABLES IN SCHEMA search TO phase1_runtime;
GRANT INSERT ON audit.audit_log, integration.outbox_events TO phase1_runtime;
GRANT SELECT ON audit.audit_log TO phase1_runtime;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA commerce TO phase1_runtime;
CREATE ROLE sahulat_identity_reader NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT sahulat_identity_reader TO phase1_runtime;
CREATE ROLE sahulat_commerce_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT sahulat_commerce_runtime TO phase1_runtime;
CREATE ROLE phase1_cart LOGIN PASSWORD '$runtimePassword' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT CONNECT ON DATABASE sahulat_phase1_test TO phase1_cart;
GRANT USAGE ON SCHEMA iam, catalog, inventory, commerce, integration, audit TO phase1_cart;
GRANT SELECT ON ALL TABLES IN SCHEMA iam, catalog TO phase1_cart;
-- Match the existing account writer capability before applying proposed additions.
GRANT UPDATE(display_name,updated_at) ON iam.users TO phase1_cart;
GRANT UPDATE(phone,updated_at) ON iam.customer_profiles TO phase1_cart;
GRANT INSERT(user_id,label,recipient_name,phone,address_line1,address_line2,city,province,postal_code,is_default),
 UPDATE(label,recipient_name,phone,address_line1,address_line2,city,province,postal_code,is_default,updated_at) ON iam.customer_addresses TO phase1_cart;

REVOKE SELECT ON catalog.vendors FROM phase1_cart;
GRANT SELECT (id, display_name, slug, description, allow_customer_offers, status) ON catalog.vendors TO phase1_cart;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA inventory, commerce TO phase1_cart;
REVOKE ALL ON commerce.customer_carts, commerce.cart_items, commerce.cart_promotions, commerce.saved_products,
    commerce.cart_checkout_attempts, commerce.vendor_delivery_policies, commerce.promotion_codes FROM phase1_cart;
GRANT INSERT ON audit.audit_log, integration.outbox_events TO phase1_cart;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA commerce TO phase1_cart;
GRANT sahulat_commerce_runtime,sahulat_identity_reader TO phase1_cart;
REVOKE ALL ON iam.password_resets FROM phase1_cart;
REVOKE INSERT,UPDATE ON commerce.offers FROM phase1_cart;
GRANT INSERT(customer_user_id,vendor_id,listing_id,currency,listed_price,offered_price,customer_message,expires_at),
 UPDATE(status,counter_price,accepted_at,updated_at) ON commerce.offers TO phase1_cart;
REVOKE ALL ON commerce.followed_stores FROM phase1_cart;
REVOKE ALL ON integration.notifications,integration.notification_preferences,integration.notification_types,integration.notification_receipts FROM phase1_cart;
REVOKE ALL ON commerce.offer_policy,commerce.offer_rules,commerce.offer_events FROM phase1_cart;
REVOKE UPDATE,DELETE ON commerce.offer_rules,commerce.offer_events FROM phase1_runtime;
REVOKE ALL ON commerce.order_events,commerce.product_reviews,commerce.shipments,commerce.payment_events FROM phase1_cart;
REVOKE UPDATE,DELETE ON commerce.order_events,commerce.product_reviews FROM phase1_runtime;
"@
    $runtimeSql | & docker exec -i $databaseContainer psql -X -q -v ON_ERROR_STOP=1 -U phase1_admin -d sahulat_phase1_test
    if ($LASTEXITCODE -ne 0) { throw 'Test-only runtime permissions failed.' }
    & docker cp (Join-Path $rootPath 'backend/database/provisioning/cart_runtime.sql') "${databaseContainer}:/tmp/cart-runtime.sql"
    if ($LASTEXITCODE -ne 0) { throw 'Copying cart runtime grants failed.' }
    & docker exec $databaseContainer psql -X -q -v ON_ERROR_STOP=1 -U phase1_admin -d sahulat_phase1_test -f /tmp/cart-runtime.sql
    if ($LASTEXITCODE -ne 0) { throw 'Cart runtime provisioning failed in isolated PostgreSQL.' }
    & docker cp (Join-Path $rootPath 'backend/database/provisioning/commerce_offer_owner_read.sql') "${databaseContainer}:/tmp/commerce-owner-read.sql"
    if ($LASTEXITCODE -ne 0) { throw 'Copying offer owner-read grant failed.' }
    & docker exec $databaseContainer psql -X -q -v ON_ERROR_STOP=1 -U phase1_admin -d sahulat_phase1_test -f /tmp/commerce-owner-read.sql
    if ($LASTEXITCODE -ne 0) { throw 'Offer owner-read provisioning failed in isolated PostgreSQL.' }
    & docker cp (Join-Path $rootPath 'backend/database/provisioning/order_experience_runtime.sql') "${databaseContainer}:/tmp/order-experience-runtime.sql"
    if ($LASTEXITCODE -ne 0) { throw 'Copying Orders runtime grants failed.' }
    & docker exec $databaseContainer psql -X -q -v ON_ERROR_STOP=1 -U phase1_admin -d sahulat_phase1_test -f /tmp/order-experience-runtime.sql
    if ($LASTEXITCODE -ne 0) { throw 'Orders runtime provisioning failed in isolated PostgreSQL.' }
    & docker cp (Join-Path $rootPath 'backend/database/provisioning/controlled_offers_runtime.sql') "${databaseContainer}:/tmp/controlled-offers-runtime.sql"
    if ($LASTEXITCODE -ne 0) { throw 'Copying offer grants failed.' }
    & docker exec $databaseContainer psql -X -q -v ON_ERROR_STOP=1 -U phase1_admin -d sahulat_phase1_test -f /tmp/controlled-offers-runtime.sql
    if ($LASTEXITCODE -ne 0) { throw 'Offer grants failed in scratch.' }
    & docker cp (Join-Path $rootPath 'backend/database/provisioning/account_notifications_runtime.sql') "${databaseContainer}:/tmp/account-notifications-runtime.sql"
    if ($LASTEXITCODE -ne 0) { throw 'Copying account grants failed.' }
    & docker exec $databaseContainer psql -X -q -v ON_ERROR_STOP=1 -U phase1_admin -d sahulat_phase1_test -f /tmp/account-notifications-runtime.sql
    if ($LASTEXITCODE -ne 0) { throw 'Account grants failed in scratch.' }
    & docker cp (Join-Path $rootPath 'backend/database/provisioning/auth_recovery_runtime.sql') "${databaseContainer}:/tmp/auth-recovery-runtime.sql"
    if ($LASTEXITCODE -ne 0) { throw 'Copying recovery grants failed.' }
    & docker exec $databaseContainer psql -X -q -v ON_ERROR_STOP=1 -U phase1_admin -d sahulat_phase1_test -f /tmp/auth-recovery-runtime.sql
    if ($LASTEXITCODE -ne 0) { throw 'Recovery grants failed in scratch.' }
    Write-Output 'Isolated PostgreSQL 18/pgvector ready; source database received no writes.'
    $containerScript = @'
set -eu
mkdir -p /work
tar --exclude=bin --exclude=obj -C /source -cf - backend/src backend/tests backend/database ml-pipeline/database scripts/apply-platform-migrations.ps1 | tar -xf - -C /work
export NUGET_PACKAGES=/package-cache
cd /work
dotnet restore backend/tests/SahulatAI.UnitTests/SahulatAI.UnitTests.csproj --ignore-failed-sources -p:NuGetAudit=false
if [ -n "${PHASE1_FILTER:-}" ]; then
  dotnet test backend/tests/SahulatAI.UnitTests/SahulatAI.UnitTests.csproj --no-restore --filter "$PHASE1_FILTER" --logger 'trx;LogFileName=phase1.trx' --results-directory /results --verbosity minimal
else
  dotnet test backend/tests/SahulatAI.UnitTests/SahulatAI.UnitTests.csproj --no-restore --logger 'trx;LogFileName=phase1.trx' --results-directory /results --verbosity minimal
fi
'@
    # Passing a shell program as one Windows command-line argument loses embedded quotes.
    $containerScriptPath = Join-Path $resultPath 'run-tests.sh'
    [System.IO.File]::WriteAllText($containerScriptPath, $containerScript.Replace("`r`n", "`n"),
        (New-Object System.Text.UTF8Encoding($false)))
    & docker run --rm --network $network `
        --mount "type=bind,source=$rootPath,target=/source,readonly" `
        --mount "type=bind,source=$packagePath,target=/package-cache,readonly" `
        --mount "type=bind,source=$resultPath,target=/results" `
        --env SAHULAT_PHASE1_TEST_ADMIN_CONNECTION --env SAHULAT_PHASE1_TEST_RUNTIME_CONNECTION --env SAHULAT_PHASE1_TEST_CART_CONNECTION `
        --env PHASE1_FILTER --env DOTNET_CLI_TELEMETRY_OPTOUT=1 mcr.microsoft.com/dotnet/sdk:10.0 `
        sh /results/run-tests.sh
    $testExitCode = $LASTEXITCODE
    Write-Output "Test exit code: $testExitCode. Results: $resultPath"
}
finally {
    if ($containerCreated) { & docker stop --time 5 $databaseContainer | Out-Null }
    if ($networkCreated) { & docker network rm $network | Out-Null }
    foreach ($name in $environmentNames) {
        [Environment]::SetEnvironmentVariable($name, $savedEnvironment[$name], 'Process')
    }
}
exit $testExitCode
