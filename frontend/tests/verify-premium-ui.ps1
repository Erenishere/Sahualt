param(
    [ValidateSet('home', 'search', 'product', 'cart', 'checkout', 'orders', 'vendor', 'admin', 'all')]
    [string]$Stage = 'all'
)
# Windows PowerShell treats native stderr notices as errors; use process exit codes.
$ErrorActionPreference = 'Continue'
$frontendRoot = Split-Path $PSScriptRoot -Parent
$evidencePath = Join-Path $frontendRoot "../docs/uat/premium-ui/$Stage"
New-Item -ItemType Directory -Path $evidencePath -Force -ErrorAction Stop | Out-Null
Push-Location $frontendRoot -ErrorAction Stop
$previousPreview = $env:SAHULAT_UI_PREVIEW
$previousStage = $env:UI_STAGE
try {
    $env:SAHULAT_UI_PREVIEW = '1'
    $env:UI_STAGE = $Stage
    & npm.cmd --loglevel=error run build 2>&1 | Tee-Object -FilePath (Join-Path $evidencePath 'build.log')
    if ($LASTEXITCODE -ne 0) { throw "Production build failed ($LASTEXITCODE)." }
    & .\node_modules\.bin\tsc.cmd --noEmit --incremental false 2>&1 | Tee-Object -FilePath (Join-Path $evidencePath 'typescript.log')
    if ($LASTEXITCODE -ne 0) { throw "TypeScript failed ($LASTEXITCODE)." }
    & node tests/premium-ui.browser.cjs
    if ($LASTEXITCODE -ne 0) { throw "Browser verification failed ($LASTEXITCODE). See $evidencePath/results.json." }
    @{ stage = $Stage; build = 'PASS'; typescript = 'PASS'; browser = 'PASS'; verifiedAt = [DateTime]::UtcNow.ToString('o') } |
        ConvertTo-Json | Set-Content (Join-Path $evidencePath 'verification.json') -Encoding UTF8 -ErrorAction Stop
} finally {
    $env:SAHULAT_UI_PREVIEW = $previousPreview
    $env:UI_STAGE = $previousStage
    Pop-Location
}
