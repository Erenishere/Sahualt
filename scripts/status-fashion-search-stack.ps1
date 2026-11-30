$ErrorActionPreference = "SilentlyContinue"
function Probe([string]$label, [string]$url) {
    try {
        $body = Invoke-RestMethod -Uri $url -TimeoutSec 2
        Write-Output ("{0}: ready ({1})" -f $label, ($body | ConvertTo-Json -Compress))
    }
    catch { Write-Output ("{0}: down" -f $label) }
}
function Port([int]$p) {
    foreach ($hostName in @("127.0.0.1", "::1")) {
        $c = New-Object System.Net.Sockets.TcpClient
        try { if ($c.ConnectAsync($hostName, $p).Wait(300)) { return "listening" } }
        catch { }
        finally { $c.Dispose() }
    }
    return "free"
}
Write-Output "Fashion search local stack"
Write-Output ("  :8001 voice      -> {0}" -f (Port 8001))
Write-Output ("  :8766 fashionclip -> {0}" -f (Port 8766))
Write-Output ("  :5272 api        -> {0}" -f (Port 5272))
Write-Output ("  :3000 frontend   -> {0}" -f (Port 3000))
Probe "voice" "http://127.0.0.1:8001/health/ready"
Probe "api" "http://localhost:5272/health/ready"
try {
    $web = Invoke-WebRequest "http://localhost:3000/shop/fashion-uat" -TimeoutSec 4 -UseBasicParsing
    Write-Output ("frontend: ready (HTTP {0})" -f $web.StatusCode)
}
catch { Write-Output "frontend: down" }
Write-Output ""
Write-Output "If ports are already listening, do not start duplicate processes in the same terminal."
Write-Output "Checks only: node scripts/fashion-search-api-uat.cjs"
