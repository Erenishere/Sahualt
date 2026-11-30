param([switch]$FashionClip, [switch]$Pashto, [switch]$PdpPreview, [switch]$CartPreview, [switch]$CartMain, [switch]$CheckoutPreview, [switch]$CheckoutMain, [switch]$OrdersPreview, [switch]$OrdersMain, [switch]$OffersPreview, [switch]$OffersMain, [switch]$AccountPreview, [switch]$AccountMain, [switch]$AuthPreview, [switch]$AuthMain)

$ErrorActionPreference = "Stop"
$rootPath = Split-Path -Parent $PSScriptRoot

function Test-LoopbackPort([int]$port) {
    foreach ($hostName in @("127.0.0.1", "::1", "localhost")) {
        $probe = New-Object System.Net.Sockets.TcpClient
        try {
            if ($probe.ConnectAsync($hostName, $port).Wait(400)) { return $true }
        }
        catch { }
        finally { $probe.Dispose() }
    }
    return $false
}

function Test-FrontendHttp() {
    try {
        $response = Invoke-WebRequest -Uri "http://localhost:3000" -TimeoutSec 4 -UseBasicParsing
        return $response.StatusCode -eq 200
    }
    catch { return $false }
}

if (([int]$PdpPreview.IsPresent + [int]$CartPreview.IsPresent + [int]$CartMain.IsPresent + [int]$CheckoutPreview.IsPresent + [int]$CheckoutMain.IsPresent + [int]$OrdersPreview.IsPresent + [int]$OrdersMain.IsPresent + [int]$OffersPreview.IsPresent + [int]$OffersMain.IsPresent + [int]$AccountPreview.IsPresent + [int]$AccountMain.IsPresent + [int]$AuthPreview.IsPresent + [int]$AuthMain.IsPresent) -gt 1) { throw 'Choose one prepared build.' }
if ($PdpPreview -or $CartPreview -or $CartMain -or $CheckoutPreview -or $CheckoutMain -or $OrdersPreview -or $OrdersMain -or $OffersPreview -or $OffersMain -or $AccountPreview -or $AccountMain -or $AuthPreview -or $AuthMain) {
    $isMain = $CartMain -or $CheckoutMain -or $OrdersMain -or $OffersMain -or $AccountMain -or $AuthMain
    $previewName = if ($AuthMain) { 'Auth main' } elseif ($AuthPreview) { 'Auth' } elseif ($AccountMain) { 'Account main' } elseif ($AccountPreview) { 'Account' } elseif ($OffersMain) { 'Offers main' } elseif ($OffersPreview) { 'Offers' } elseif ($OrdersMain) { 'Orders main' } elseif ($OrdersPreview) { 'Orders' } elseif ($CheckoutMain) { 'Checkout main' } elseif ($CheckoutPreview) { 'Checkout' } elseif ($CartMain) { 'Cart main' } elseif ($CartPreview) { 'Cart' } else { 'PDP' }
    $previewDirectory = if ($AuthMain) { '.next-auth-main' } elseif ($AuthPreview) { '.next-auth-preview' } elseif ($AccountMain) { '.next-account-main' } elseif ($AccountPreview) { '.next-account-preview' } elseif ($OffersMain) { '.next-offers-main' } elseif ($OffersPreview) { '.next-offers-preview' } elseif ($OrdersMain) { '.next-orders-main' } elseif ($OrdersPreview) { '.next-orders-preview' } elseif ($CheckoutMain) { '.next-checkout-main' } elseif ($CheckoutPreview) { '.next-checkout-preview' } elseif ($CartMain) { '.next-cart-main' } elseif ($CartPreview) { '.next-cart-preview' } else { '.next-preview' }
    $frontendPort = if ($isMain) { 3000 } else { 3002 }
    $frontendHost = if ($isMain) { 'localhost' } else { '127.0.0.1' }
    if ($FashionClip -or $Pashto) { throw 'The verified PDP preview was built with experiment flags disabled.' }
    if (Test-LoopbackPort $frontendPort) { throw "Frontend port $frontendPort is already occupied; no service was changed." }
    $frontendPath = Join-Path $rootPath 'frontend'
    if (-not (Test-Path -LiteralPath (Join-Path $frontendPath "$previewDirectory/BUILD_ID") -PathType Leaf)) {
        throw "The prepared $previewName preview build is missing."
    }
    $previewVariables = @{
        SAHULAT_FRONTEND_PREVIEW = '1'
        SAHULAT_CART_PREVIEW = if ($CartPreview) { '1' } else { '0' }
        SAHULAT_CART_MAIN = if ($CartMain) { '1' } else { '0' }
        SAHULAT_CHECKOUT_PREVIEW = if ($CheckoutPreview) { '1' } else { '0' }
        SAHULAT_CHECKOUT_MAIN = if ($CheckoutMain) { '1' } else { '0' }
        SAHULAT_AUTH_PREVIEW = if ($AuthPreview) { '1' } else { '0' }
        SAHULAT_AUTH_MAIN = if ($AuthMain) { '1' } else { '0' }
        SAHULAT_ACCOUNT_PREVIEW = if ($AccountPreview) { '1' } else { '0' }
        SAHULAT_ACCOUNT_MAIN = if ($AccountMain) { '1' } else { '0' }
        SAHULAT_OFFERS_PREVIEW = if ($OffersPreview) { '1' } else { '0' }
        SAHULAT_OFFERS_MAIN = if ($OffersMain) { '1' } else { '0' }
        SAHULAT_ORDERS_PREVIEW = if ($OrdersPreview) { '1' } else { '0' }
        SAHULAT_ORDERS_MAIN = if ($OrdersMain) { '1' } else { '0' }
        NEXT_PUBLIC_BACKEND_URL = if ($isMain) { 'http://localhost:5272' } else { 'http://127.0.0.1:5273' }
        NEXT_PUBLIC_FASHIONCLIP_CATALOG_ENABLED = '0'
        NEXT_PUBLIC_EXPERIMENTAL_PASHTO = '0'
    }
    $previousValues = @{}
    foreach ($name in $previewVariables.Keys) {
        $previousValues[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
        [Environment]::SetEnvironmentVariable($name, $previewVariables[$name], 'Process')
    }
    Push-Location $frontendPath
    try {
        Write-Host "Starting the prepared $previewName build at http://${frontendHost}:$frontendPort."
        & node node_modules/next/dist/bin/next start --hostname $frontendHost --port $frontendPort
        if ($LASTEXITCODE -ne 0) { throw "$previewName preview exited with an error." }
    }
    finally {
        Pop-Location
        foreach ($name in $previousValues.Keys) {
            [Environment]::SetEnvironmentVariable($name, $previousValues[$name], 'Process')
        }
    }
    return
}

if (Test-FrontendHttp) {
    Write-Host "Next.js is already serving http://localhost:3000; not starting a second dev server."
    Write-Host "Open http://localhost:3000/shop/fashion-uat for fashion UAT."
    return
}

$listeners = @(Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue |
    Select-Object -ExpandProperty OwningProcess -Unique)
if ($listeners.Count -gt 0 -or (Test-LoopbackPort 3000)) {
    $detail = if ($listeners.Count -gt 0) { " (PID $($listeners -join ', '))" } else { "" }
    throw "Port 3000 is in use but did not respond to HTTP.$detail Stop that process or free the port, then retry."
}

$env:NEXT_PUBLIC_BACKEND_URL = "http://localhost:5272"
if ($FashionClip) { $env:NEXT_PUBLIC_FASHIONCLIP_CATALOG_ENABLED = "1" }
if ($Pashto) { $env:NEXT_PUBLIC_EXPERIMENTAL_PASHTO = "1" }
Push-Location (Join-Path $rootPath "frontend")
try {
    & node node_modules/next/dist/bin/next dev --hostname localhost --port 3000
    if ($LASTEXITCODE -ne 0) { throw "Frontend exited with an error." }
}
finally {
    Pop-Location
    Remove-Item Env:NEXT_PUBLIC_BACKEND_URL -ErrorAction SilentlyContinue
    if ($FashionClip) { Remove-Item Env:NEXT_PUBLIC_FASHIONCLIP_CATALOG_ENABLED -ErrorAction SilentlyContinue }
    if ($Pashto) { Remove-Item Env:NEXT_PUBLIC_EXPERIMENTAL_PASHTO -ErrorAction SilentlyContinue }
}
