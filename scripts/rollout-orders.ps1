param([switch]$Apply, [ValidateSet('Orders','Offers','Account','Auth')][string]$Feature = 'Orders')

$ErrorActionPreference = 'Stop'
$rootPath = Split-Path -Parent $PSScriptRoot
$featureName = $Feature.ToLowerInvariant()
$featureRoute = if ($Feature -eq 'Auth') { '/login' } elseif ($Feature -eq 'Account') { '/account' } elseif ($Feature -eq 'Offers') { '/account/offers' } else { '/orders' }
if ($Feature -eq 'Auth') {
    $image = 'sahulat-api:auth-20261115'
    $imageId = 'sha256:3d6c4e998b36a3e620301d3317e6c84d7c76f1554c4380aede6e73c23e1b866f'
    $previousImageId = 'sha256:2f94af541471793be65a420328297e27e951ed0940ea2b974e434dbc3a9986b0'
    $builds = @{ preview = 'xGfXg16kkBVM3N5AxCwSN'; main = 'QH_cpVXIG8fMv3DUXB0iF' }
    $expectedChecks = 24
} elseif ($Feature -eq 'Account') {
    $image = 'sahulat-api:account-20261114'
    $imageId = 'sha256:2f94af541471793be65a420328297e27e951ed0940ea2b974e434dbc3a9986b0'
    $previousImageId = 'sha256:36dd9392b936341ebc23748c6f213e2a24ad135e9389e294719350e25a4189fc'
    $builds = @{ preview = 'mAXPKcb8ALGjWsDMLQryB'; main = '9vnzXCxlrPlUvxn9W6baq' }
    $expectedChecks = 21
} elseif ($Feature -eq 'Offers') {
    $image = 'sahulat-api:offers-20261114'
    $imageId = 'sha256:36dd9392b936341ebc23748c6f213e2a24ad135e9389e294719350e25a4189fc'
    $previousImageId = 'sha256:0b227856b9b7de6f9841e6549d7f8aa918329f7f49f05cf278d241bdb296af8b'
    $builds = @{ preview = 'izEYrZnTTsT_XnqbwNC5j'; main = '7uD2WOTctO1_-gCcqjsrF' }
    $expectedChecks = 20
} else {
    $image = 'sahulat-api:orders-20261113'
    $imageId = 'sha256:0b227856b9b7de6f9841e6549d7f8aa918329f7f49f05cf278d241bdb296af8b'
    $previousImageId = 'sha256:ec4022fda3e73ed7e8a28de51511402b85c7b32629cfc761d1db500a90fb551d'
    $builds = @{ preview = '0q-agj-yb9PeXQBJ9LW59'; main = 'LnxU-aAIChO_-unogWUmI' }
    $expectedChecks = 19
}
$logPath = Join-Path $rootPath "backend/obj/local-runtime/$featureName-rollout"

function Invoke-LocalDocker([string[]]$Arguments) {
    $output = & docker.exe @Arguments
    if ($LASTEXITCODE -ne 0) { throw "Docker operation failed: $($Arguments[0])." }
    return $output
}

function Remove-OldApiContainers {
    [CmdletBinding(SupportsShouldProcess)]
    param(
        [ValidateSet(5272,5273)][int]$Port,
        [string]$PreserveRollback,
        [switch]$KeepLatestFailure
    )
    $activeName = "sahulat-api-$Port"
    $active = ((Invoke-LocalDocker @('inspect', $activeName)) | ConvertFrom-Json)[0]
    if (-not $active.State.Running -or $active.Image -notin @($imageId,$previousImageId)) {
        throw 'Retention requires the expected active API; no container was removed.'
    }
    $candidates = @()
    foreach ($name in @(Invoke-LocalDocker @('ps','-a','--filter',"name=^/$activeName-",'--format','{{.Names}}'))) {
        if ($name -notmatch "^$activeName-(pre|failed)-(orders|offers|account|auth)-[0-9]{8}-[0-9]{6}-[0-9a-f]{6}$") { continue }
        $container = ((Invoke-LocalDocker @('inspect', $name)) | ConvertFrom-Json)[0]
        $managedImage = $container.Config.Image -match '^sahulat-api:[a-zA-Z0-9_.-]+$'
        if (-not $managedImage -and $container.Config.Image -eq $container.Image) {
            # A restored rollback can be created from its immutable image ID.
            $tags = (Invoke-LocalDocker @('image','inspect',$container.Image,'--format','{{json .RepoTags}}')) | ConvertFrom-Json
            $managedImage = @($tags | Where-Object { $_ -match '^sahulat-api:[a-zA-Z0-9_.-]+$' }).Count -gt 0
        }
        # Only rollout-created disposable API containers. Never force removal,
        # remove volumes, or touch writable containers that might hold data.
        if ($container.State.Running -or $container.State.Status -notin @('exited','created') -or
            -not $container.HostConfig.ReadonlyRootfs -or
            -not $managedImage -or
            @($container.Mounts | Where-Object { $_.Type -eq 'volume' }).Count) { continue }
        $candidates += [pscustomobject]@{Name=$name;Id=$container.Id;Created=$container.Created}
    }
    $rollbacks = @($candidates | Where-Object { $_.Name -like "$activeName-pre-*" } | Sort-Object Created -Descending)
    if ($PreserveRollback -and $rollbacks.Name -notcontains $PreserveRollback) {
        Write-Warning 'The saved rollback container is unavailable; preserving the latest eligible stopped copy.'
    }
    $keepRollback = if ($PreserveRollback -and $rollbacks.Name -contains $PreserveRollback) { $PreserveRollback }
        elseif ($rollbacks.Count) { $rollbacks[0].Name } else { $null }
    $failures = @($candidates | Where-Object { $_.Name -like "$activeName-failed-*" } | Sort-Object Created -Descending)
    $keepFailure = if ($KeepLatestFailure -and $failures.Count) { $failures[0].Name } else { $null }
    foreach ($candidate in $candidates) {
        if ($candidate.Name -in @($keepRollback,$keepFailure)) { continue }
        if ($PSCmdlet.ShouldProcess($candidate.Name,'Remove stopped disposable API container')) {
            Invoke-LocalDocker @('rm',$candidate.Id) | Out-Null
            Write-Host "Removed old API container: $($candidate.Name)"
        }
    }
}

function Test-SmtpReloadRequired($Container) {
    if ($Feature -ne 'Auth') { return $false }
    $path = Join-Path $rootPath 'backend/.local-smtp.json'
    $desired = if (Test-Path -LiteralPath $path) { Get-Content -LiteralPath $path -Raw | ConvertFrom-Json } else { $null }
    $current = @{}
    foreach ($entry in $Container.Config.Env) { $parts=$entry.Split('=',2); $current[$parts[0]]=$parts[1] }
    $enabled = [bool]$desired.Enabled
    if (($current['Smtp__Enabled'] -eq 'true') -ne $enabled) { return $true }
    if (-not $enabled) { return $false }
    foreach ($field in @('Host','Port','Username','FromAddress')) {
        if ([string]$current["Smtp__$field"] -cne [string]$desired.$field) { return $true }
    }
    $secure = $desired.PasswordEncrypted | ConvertTo-SecureString
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try { return $current['Smtp__Password'] -cne [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer); $secure.Dispose() }
}

function Inspect-Stage([string]$Stage) {
    $main = $Stage -eq 'main'
    $port = if ($main) { 5272 } else { 5273 }
    $frontendPort = if ($main) { 3000 } else { 3002 }
    $origin = if ($main) { 'http://localhost:3000' } else { 'http://127.0.0.1:3002' }
    $api = if ($main) { 'http://localhost:5272' } else { 'http://127.0.0.1:5273' }
    $name = "sahulat-api-$port"
    $container = ((Invoke-LocalDocker @('inspect', $name)) | ConvertFrom-Json)[0]
    if (-not $container.State.Running -or $container.Image -notin @($imageId, $previousImageId) -or
        $container.Config.Env -notcontains "Frontend__Origin=$origin") {
        throw "$Stage API is not the expected local service; nothing was stopped."
    }
    $listeners = @(Get-NetTCPConnection -LocalPort $frontendPort -State Listen |
        Select-Object -ExpandProperty OwningProcess -Unique)
    if ($listeners.Count -ne 1) { throw "Expected one frontend owner on port $frontendPort." }
    $process = Get-CimInstance Win32_Process -Filter "ProcessId = $($listeners[0])"
    $hostName = if ($main) { 'localhost' } else { '127.0.0.1' }
    if ($process.Name -ne 'node.exe' -or
        $process.CommandLine -notmatch [regex]::Escape("next start --hostname $hostName --port $frontendPort")) {
        throw "$Stage frontend is not the expected Next.js process."
    }
    $html = (Invoke-WebRequest -Uri $origin -UseBasicParsing -TimeoutSec 10).Content
    $oldFlag = $null
    foreach ($candidateFeature in @('Cart', 'Checkout', 'Orders', 'Offers', 'Account', 'Auth')) {
        $flag = $candidateFeature + $(if ($main) { 'Main' } else { 'Preview' })
        $directory = '.next-' + $candidateFeature.ToLowerInvariant() + $(if ($main) { '-main' } else { '-preview' })
        $idPath = Join-Path $rootPath "frontend/$directory/BUILD_ID"
        if (Test-Path -LiteralPath $idPath) {
            $id = (Get-Content -LiteralPath $idPath -Raw).Trim()
            if ($id -and $html.Contains($id)) { $oldFlag = $flag; break }
        }
    }
    if (-not $oldFlag) { throw "Cannot identify a restorable $Stage frontend build." }
    return [pscustomobject]@{
        Stage = $Stage; Port = $port; FrontendPort = $frontendPort; Origin = $origin; Api = $api
        Container = $name; PreviousImage = $container.Image; FrontendPid = $process.ProcessId
        PreviousFrontendFlag = $oldFlag
        SmtpReloadRequired = Test-SmtpReloadRequired $container
        FashionClip = $container.Config.Env -contains 'FashionClipCatalog__Enabled=true'
    }
}

function Start-Frontend([string]$Flag, [string]$Label) {
    $process = Start-Process powershell.exe -WindowStyle Hidden -WorkingDirectory $rootPath `
        -ArgumentList @('-NoProfile', '-File', 'scripts/run-local-frontend.ps1', "-$Flag") `
        -RedirectStandardOutput (Join-Path $logPath "$Label.stdout.log") `
        -RedirectStandardError (Join-Path $logPath "$Label.stderr.log") -PassThru
    return $process.Id
}

function Wait-Ready([string]$Url, [string]$BuildId) {
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        try {
            $response = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 2
            if ($response.StatusCode -eq 200 -and
                (($BuildId -and $response.Content.Contains($BuildId)) -or
                 (-not $BuildId -and ($response.Content | ConvertFrom-Json).status -eq 'ready'))) { return }
        } catch { }
        Start-Sleep -Seconds 1
    }
    throw "Readiness failed for $Url."
}

function Wait-PortFree([int]$Port) {
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        if (-not @(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue).Count) { return }
        Start-Sleep -Milliseconds 100
    }
    throw "Port $Port was not released."
}

function Verify-Feature($State) {
    $names = @('BROWSER_TEST_URL', 'BROWSER_API_URL', 'ORDERS_QA', 'CHECKOUT_QA', 'OFFERS_QA', 'ACCOUNT_QA', 'AUTH_QA')
    $previous = @{}
    foreach ($name in $names) { $previous[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }
    $started = [DateTime]::UtcNow
    try {
        $env:BROWSER_TEST_URL = $State.Origin
        $env:BROWSER_API_URL = $State.Api
        $env:ORDERS_QA = if ($Feature -eq 'Orders') { '1' } else { '0' }
        $env:CHECKOUT_QA = '0'
        $env:AUTH_QA = if ($Feature -eq 'Auth') { '1' } else { '0' }
        $env:ACCOUNT_QA = if ($Feature -eq 'Account') { '1' } else { '0' }
        $env:OFFERS_QA = if ($Feature -eq 'Offers') { '1' } else { '0' }
        Push-Location (Join-Path $rootPath 'frontend')
        try {
            & node tests/cart-live.browser.cjs | Out-Host
            if ($LASTEXITCODE -ne 0) { throw "$($State.Stage) $Feature acceptance failed; inspect its scoped cleanup report." }
        } finally { Pop-Location }
        $resultPath = Join-Path $rootPath "docs/uat/phase-two-$featureName/live-$($State.Stage)/results.json"
        $result = Get-Content -LiteralPath $resultPath -Raw | ConvertFrom-Json
        if ((Get-Item -LiteralPath $resultPath).LastWriteTimeUtc -lt $started -or
            $result.web -ne $State.Origin -or $result.api -ne $State.Api -or
            $result.passed -lt $expectedChecks -or $result.failed -ne 0 -or -not $result.cleanup) {
            throw 'Fresh successful acceptance and cleanup evidence was not produced.'
        }
        return $result.passed
    } finally {
        foreach ($name in $names) { [Environment]::SetEnvironmentVariable($name, $previous[$name], 'Process') }
    }
}

Push-Location $rootPath
try {
    if ((Invoke-LocalDocker @('image', 'inspect', $image, '--format', '{{.Id}}')).Trim() -ne $imageId) {
        throw "Prepared $Feature image identity mismatch."
    }
    foreach ($stage in @('preview', 'main')) {
        $actual = (Get-Content -LiteralPath "frontend/.next-$featureName-$stage/BUILD_ID" -Raw).Trim()
        if ($actual -ne $builds[$stage]) { throw "$stage $Feature build identity mismatch." }
    }
    # Validate both original services before permitting any cutover.
    $states = @(Inspect-Stage 'preview'; Inspect-Stage 'main')
    if (-not $Apply) {
        $states | Select-Object Stage, Container, PreviousImage, FrontendPid, PreviousFrontendFlag, Origin, Api, SmtpReloadRequired
        Write-Output 'PLAN ONLY: no services changed. -Apply deploys preview, requires fresh live acceptance/cleanup, then deploys main.'
        return
    }
    New-Item -ItemType Directory -Force -Path $logPath | Out-Null
    foreach ($initial in $states) {
        $state = Inspect-Stage $initial.Stage
        $stage = $state.Stage
        $flag = $Feature + $(if ($stage -eq 'main') { 'Main' } else { 'Preview' })
        $stamp = (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [Guid]::NewGuid().ToString('N').Substring(0, 6)
        $rollback = "$($state.Container)-pre-$featureName-$stamp"
        $apiMoved = $false
        $apiStopped = $false
        $frontendStopped = $false
        try {
            if ($state.PreviousImage -ne $imageId -or $state.SmtpReloadRequired) {
                Invoke-LocalDocker @('stop', '--time', '15', $state.Container) | Out-Null
                $apiStopped = $true
                Invoke-LocalDocker @('rename', $state.Container, $rollback) | Out-Null
                $apiMoved = $true
                $arguments = @('-NoProfile', '-File', 'scripts/run-local-vendor-api.ps1', '-Container',
                    '-Port', $state.Port, '-FrontendOrigin', $state.Origin, '-Image', $image)
                if ($state.FashionClip) { $arguments += '-FashionClip' }
                & powershell.exe @arguments
                if ($LASTEXITCODE -ne 0) { throw "$stage $Feature API launch failed." }
                if ((Invoke-LocalDocker @('inspect', $state.Container, '--format', '{{.Image}}')).Trim() -ne $imageId) {
                    throw "Started API image does not match the verified $Feature image."
                }
            }
            Wait-Ready "$($state.Api)/health/ready" ''
            if ($state.PreviousFrontendFlag -ne $flag) {
                # Recheck the port owner immediately before stopping the inspected frontend.
                $owners = @(Get-NetTCPConnection -LocalPort $state.FrontendPort -State Listen |
                    Select-Object -ExpandProperty OwningProcess -Unique)
                if ($owners.Count -ne 1 -or $owners[0] -ne $state.FrontendPid) { throw 'Frontend owner changed.' }
                Stop-Process -Id $state.FrontendPid -Force
                $frontendStopped = $true
                Wait-PortFree $state.FrontendPort
                Start-Frontend $flag "$stage-$stamp" | Out-Null
            }
            Wait-Ready "$($state.Origin)$featureRoute" $builds[$stage]
            $passed = Verify-Feature $state
            [pscustomobject]@{ Stage = $stage; Url = "$($state.Origin)$featureRoute"; Passed = $passed
                ImageId = $imageId; BuildId = $builds[$stage]; RollbackContainer = if ($apiMoved) { $rollback } else { $null }
                VerifiedAt = [DateTime]::UtcNow.ToString('o') } |
                ConvertTo-Json | Set-Content -LiteralPath (Join-Path $logPath "$stage-verified.json") -Encoding utf8
            Write-Output "$stage $Feature deployment and scoped cleanup verified: $passed checks passed."
            try { Remove-OldApiContainers -Port $state.Port -PreserveRollback $(if ($apiMoved) { $rollback } else { $null }) }
            catch { Write-Warning "Deployment remains verified; old container cleanup needs attention: $($_.Exception.Message)" }
        } catch {
            $failure = $_
            if ($apiMoved) {
                $current = @(Invoke-LocalDocker @('ps', '-a', '--filter', "name=^/$($state.Container)$", '--format', '{{.Names}}'))
                if ($current.Count) {
                    if ((Invoke-LocalDocker @('inspect', $state.Container, '--format', '{{.Image}}')).Trim() -ne $imageId) {
                        throw 'Rollback found an unexpected API container; operator inspection is required.'
                    }
                    Invoke-LocalDocker @('stop', '--time', '5', $state.Container) | Out-Null
                    Invoke-LocalDocker @('rename', $state.Container, "$($state.Container)-failed-$featureName-$stamp") | Out-Null
                }
                Invoke-LocalDocker @('rename', $rollback, $state.Container) | Out-Null
                Invoke-LocalDocker @('start', $state.Container) | Out-Null
            } elseif ($apiStopped) { Invoke-LocalDocker @('start', $state.Container) | Out-Null }
            if ($frontendStopped) {
                $owners = @(Get-NetTCPConnection -LocalPort $state.FrontendPort -State Listen -ErrorAction SilentlyContinue |
                    Select-Object -ExpandProperty OwningProcess -Unique)
                foreach ($ownerId in $owners) {
                    $process = Get-CimInstance Win32_Process -Filter "ProcessId = $ownerId"
                    if ($process.Name -ne 'node.exe' -or $process.ParentProcessId -eq 0) {
                        throw 'Rollback found an unexpected port owner; inspect before stopping it.'
                    }
                    $parent = Get-CimInstance Win32_Process -Filter "ProcessId = $($process.ParentProcessId)"
                    if ($parent.CommandLine -notmatch [regex]::Escape("-$flag")) {
                        throw 'Rollback found a frontend not started by this rollout.'
                    }
                    Stop-Process -Id $ownerId -Force
                }
                Wait-PortFree $state.FrontendPort
                Start-Frontend $state.PreviousFrontendFlag "$stage-rollback-$stamp" | Out-Null
            }
            try {
                Wait-Ready "$($state.Api)/health/ready" ''
                Remove-OldApiContainers -Port $state.Port -KeepLatestFailure
            } catch { Write-Warning "Rollback container cleanup deferred: $($_.Exception.Message)" }
            throw $failure
        }
    }
} finally { Pop-Location }
