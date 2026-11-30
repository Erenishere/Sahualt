$ErrorActionPreference = 'Stop'
$rootPath = Split-Path -Parent $PSScriptRoot
$psql = 'C:\Program Files\PostgreSQL\18\bin\psql.exe'
$suffix = [Guid]::NewGuid().ToString('N')
$customerEmail = "phase1-browser-customer-$suffix@example.invalid"
$adminEmail = "phase1-browser-admin-$suffix@example.invalid"
$previousPassword = $env:PGPASSWORD
$previousAccounts = $env:SAHULAT_PHASE1_BROWSER_ACCOUNTS
$testExitCode = 1

function Literal([string]$value) { return "'" + $value.Replace("'", "''") + "'" }
try {
    $line = Get-Content -LiteralPath (Join-Path $rootPath 'ml-pipeline/.env') |
        Where-Object { $_ -match '^\s*DATABASE_URL\s*=' } | Select-Object -First 1
    $source = [uri](($line -replace '^\s*DATABASE_URL\s*=\s*', '').Trim().Trim('"').Trim("'"))
    if ($source.Host -notin @('localhost', '127.0.0.1', '::1') -or
        $source.AbsolutePath -ne '/sahulat_ai_dev' -or $source.Port -ne 5432) {
        throw 'Browser fixtures are permitted only in the existing local development database.'
    }
    $credentials = $source.UserInfo.Split(':', 2)
    $env:PGPASSWORD = [uri]::UnescapeDataString($credentials[1])
    $pgArguments = @('-X', '-w', '-q', '-v', 'ON_ERROR_STOP=1', '-h', $source.Host,
        '-p', $source.Port, '-U', [uri]::UnescapeDataString($credentials[0]), '-d', 'sahulat_ai_dev')
    $runtime = Get-Content -LiteralPath (Join-Path $rootPath 'backend/.local-runtime-secrets.json') -Raw | ConvertFrom-Json
    $templateEmail = Literal $runtime.vendorEmail.ToLowerInvariant()
    $customer = Literal $customerEmail
    $admin = Literal $adminEmail
    # Copy an existing test-account hash without exposing it; never change that account's roles.
    $setup = @"
BEGIN;
INSERT INTO iam.users (email, email_normalized, password_hash, display_name, status, email_verified_at)
SELECT fixtures.email, fixtures.email, u.password_hash, 'Isolated Phase 1 browser fixture', 'active', now()
FROM iam.users u CROSS JOIN (VALUES ($customer), ($admin)) fixtures(email)
WHERE u.email_normalized = $templateEmail AND u.status = 'active';
INSERT INTO iam.user_roles(user_id, role)
SELECT id, CASE WHEN email_normalized = $customer THEN 'customer' ELSE 'platform_admin' END
FROM iam.users WHERE email_normalized IN ($customer, $admin);
INSERT INTO iam.customer_profiles(user_id)
SELECT id FROM iam.users WHERE email_normalized = $customer;
COMMIT;
"@
    $setup | & $psql @pgArguments
    if ($LASTEXITCODE -ne 0) { throw 'Temporary browser fixture creation failed.' }
    $env:SAHULAT_PHASE1_BROWSER_ACCOUNTS = @{
        customer = @{ email = $customerEmail; password = $runtime.vendorPassword }
        admin = @{ email = $adminEmail; password = $runtime.vendorPassword }
    } | ConvertTo-Json -Compress
    Push-Location (Join-Path $rootPath 'frontend')
    try { & node tests/phase-one-routes.browser.cjs; $testExitCode = $LASTEXITCODE }
    finally { Pop-Location }
}
finally {
    if ($pgArguments) {
        $cleanup = @"
BEGIN;
DELETE FROM iam.customer_profiles WHERE user_id IN (
    SELECT id FROM iam.users WHERE email_normalized IN ('$customerEmail', '$adminEmail')
    AND display_name = 'Isolated Phase 1 browser fixture');
DELETE FROM iam.user_roles WHERE user_id IN (
    SELECT id FROM iam.users WHERE email_normalized IN ('$customerEmail', '$adminEmail')
    AND display_name = 'Isolated Phase 1 browser fixture');
DELETE FROM iam.users WHERE email_normalized IN ('$customerEmail', '$adminEmail')
    AND display_name = 'Isolated Phase 1 browser fixture';
COMMIT;
"@
        $cleanup | & $psql @pgArguments
        if ($LASTEXITCODE -ne 0) { throw 'Temporary browser fixture cleanup failed.' }
        Write-Output 'Temporary customer/admin browser fixtures removed; existing accounts were unchanged.'
    }
    $env:PGPASSWORD = $previousPassword
    $env:SAHULAT_PHASE1_BROWSER_ACCOUNTS = $previousAccounts
}
exit $testExitCode
