param([switch]$Json)
$ErrorActionPreference = "Stop"
$rootPath = Split-Path -Parent $PSScriptRoot
$candidates = @(
    (Join-Path $rootPath "backend/src/SahulatAI.Api/bin/Debug/net10.0/SahulatAI.Api.dll"),
    (Join-Path $rootPath "backend/tests/SahulatAI.UnitTests/bin/vendor-platform/SahulatAI.Api.dll")
)
function Test-Bin([string]$path) {
    if (-not (Test-Path -LiteralPath $path)) { return "missing" }
    try {
        $null = [System.Reflection.Assembly]::LoadFile($path)
        return "loadable"
    }
    catch {
        if ($_.Exception.Message -match "0x800711C7|Application Control") { return "blocked" }
        return "error"
    }
}
$report = [ordered]@{
    policyHint = "VerifiedAndReputableDesktop (Smart App Control). Fresh local builds are blocked until Windows grants ESBCACHE reputation or policy is adjusted."
    testedAt = (Get-Date).ToUniversalTime().ToString("o")
    bins = @{}
}
foreach ($path in $candidates) {
    $report.bins[$path] = Test-Bin $path
}
$reputed = $report.bins[$candidates[1]]
$fresh = $report.bins[$candidates[0]]
$report.recommendedStart = if ($reputed -eq "loadable") {
    "powershell -NoProfile -ExecutionPolicy Bypass -File scripts/run-local-vendor-api.ps1 -FashionClip -UseReputedBin"
}
elseif ($fresh -eq "loadable") {
    "powershell -NoProfile -ExecutionPolicy Bypass -File scripts/run-local-vendor-api.ps1 -FashionClip"
}
else {
    "Adjust Smart App Control for this repo, use Docker Linux hosting, or refresh the reputed vendor-platform publish output."
}
if ($Json) { $report | ConvertTo-Json -Depth 4; return }
Write-Output "WDAC API probe at $($report.testedAt)"
foreach ($entry in $report.bins.GetEnumerator()) { Write-Output ("  {0} : {1}" -f $entry.Value, $entry.Key) }
Write-Output ""
Write-Output $report.policyHint
Write-Output ""
Write-Output ("Start: {0}" -f $report.recommendedStart)
