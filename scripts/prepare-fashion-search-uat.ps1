param([switch]$Apply, [switch]$Status)
$ErrorActionPreference = 'Stop'
if ($Apply -and $Status) { throw 'Choose Apply or Status.' }
if (-not $Apply -and -not $Status) {
    Write-Output 'Plan: repair the existing catalog-reader function grant and create one local fashion-uat vendor owned by the existing local test user. No migrations or existing inventory changes.'
    return
}
$rootPath = Split-Path -Parent $PSScriptRoot
$runtime = Get-Content -LiteralPath (Join-Path $rootPath 'backend/.local-runtime-secrets.json') -Raw | ConvertFrom-Json
$dbLine = Get-Content -LiteralPath (Join-Path $rootPath 'ml-pipeline/.env') | Where-Object { $_ -match '^\s*DATABASE_URL\s*=' } | Select-Object -First 1
if (-not $dbLine) { throw 'Local database configuration is missing.' }
$dbUri = [uri](($dbLine -replace '^\s*DATABASE_URL\s*=\s*','').Trim().Trim('"').Trim("'"))
if ($dbUri.Host -notin @('localhost','127.0.0.1','::1') -or $dbUri.AbsolutePath -ne '/sahulat_ai_dev') { throw 'Only the existing local development database is allowed.' }
if ($runtime.vendorEmail -ne 'vendor@sahulat-ai.local') { throw 'The expected local test owner is not configured.' }
$dbCredentials = $dbUri.UserInfo.Split(':',2)
if ($dbCredentials.Count -ne 2) { throw 'Local database credentials are missing.' }
$previousPassword = $env:PGPASSWORD
try {
    $env:PGPASSWORD = [uri]::UnescapeDataString($dbCredentials[1])
    $sql = @'
BEGIN;
GRANT EXECUTE ON FUNCTION catalog.product_has_required_attributes(uuid) TO sahulat_assistant_reader;
INSERT INTO catalog.vendors (display_name, slug, description, status, created_by_user_id)
SELECT 'Sahulat Fashion UAT', 'fashion-uat',
       'Fashion-only local acceptance catalog. Demonstration products and stock; no real sales or fulfillment.', 'active', id
FROM iam.users WHERE email_normalized = 'vendor@sahulat-ai.local' AND status = 'active'
ON CONFLICT (slug) DO NOTHING;
INSERT INTO iam.vendor_memberships (vendor_id, user_id, role, status)
SELECT v.id, u.id, 'owner', 'active' FROM catalog.vendors v
JOIN iam.users u ON u.id = v.created_by_user_id
WHERE v.slug = 'fashion-uat' AND u.email_normalized = 'vendor@sahulat-ai.local'
ON CONFLICT (vendor_id, user_id) DO NOTHING;
COMMIT;
SELECT slug, display_name FROM catalog.vendors WHERE slug = 'fashion-uat';
'@
    if ($Status) {
        $sql = @'
SELECT v.slug, p.status, count(p.id) AS products
FROM catalog.vendors v LEFT JOIN catalog.products p ON p.vendor_id = v.id
WHERE v.slug = 'fashion-uat' GROUP BY v.slug, p.status ORDER BY p.status;
'@
    }
    $sql | & 'C:\Program Files\PostgreSQL\18\bin\psql.exe' -X -v ON_ERROR_STOP=1 -h $dbUri.Host -p $dbUri.Port -U ([uri]::UnescapeDataString($dbCredentials[0])) -d sahulat_ai_dev
    if ($LASTEXITCODE -ne 0) { throw 'Local fashion UAT preparation failed.' }
}
finally { $env:PGPASSWORD = $previousPassword }
