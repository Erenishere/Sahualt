param(
    [switch]$FashionClip,
    [switch]$UseReputedBin,
    [switch]$Container,
    [ValidateSet(5272, 5273)][int]$Port = 5272,
    [ValidateSet('http://localhost:3000', 'http://127.0.0.1:3002')][string]$FrontendOrigin = 'http://localhost:3000',
    [ValidatePattern('^sahulat-api:[a-zA-Z0-9_.-]+$')][string]$Image = 'sahulat-api:local'
)

$ErrorActionPreference = "Stop"
if ($Port -eq 5272 -and $FrontendOrigin -ne 'http://localhost:3000') {
    throw 'The main API keeps its existing frontend origin. Use port 5273 for an isolated preview.'
}
$rootPath = Split-Path -Parent $PSScriptRoot
$reputedApiDir = Join-Path $rootPath "backend/tests/SahulatAI.UnitTests/bin/vendor-platform"
$reputedApiExe = Join-Path $reputedApiDir "SahulatAI.Api.exe"
$secretPath = Join-Path $rootPath "backend/.local-runtime-secrets.json"
if (-not (Test-Path -LiteralPath $secretPath -PathType Leaf)) {
    throw "Run the local bootstrap before starting the vendor API."
}
$settings = Get-Content -LiteralPath $secretPath -Raw | ConvertFrom-Json
if ($settings.databaseName -ne "sahulat_ai_dev" -or
    $settings.host -notin @("localhost", "127.0.0.1", "::1") -or
    $settings.port -ne 5432 -or
    [string]::IsNullOrWhiteSpace($settings.assistant) -or
    [string]::IsNullOrWhiteSpace($settings.identity) -or
    [string]::IsNullOrWhiteSpace($settings.registration)) {
    throw "Unexpected local runtime target. Run .\scripts\bootstrap-local-vendor.ps1 -Apply if secrets are missing."
}

$base = "Host=$($settings.host);Port=$($settings.port);Database=sahulat_ai_dev"
if ($Container) {
    if ($UseReputedBin) { throw 'Container mode requires the fresh image, not a cached Windows binary.' }
    $base = 'Host=host.docker.internal;Port=5432;Database=sahulat_ai_dev;GSS Encryption Mode=Disable'
}
$env:ConnectionStrings__AssistantReader = "$base;Username=sahulat_api_assistant;Password=$($settings.assistant)"
$env:ConnectionStrings__IdentityReader = "$base;Username=sahulat_api_identity;Password=$($settings.identity)"
$env:ConnectionStrings__RegistrationWriter = "$base;Username=sahulat_api_registration;Password=$($settings.registration)"
if (-not [string]::IsNullOrWhiteSpace($settings.catalogWriter)) {
    $env:ConnectionStrings__CatalogWriter = "$base;Username=sahulat_api_catalog_writer;Password=$($settings.catalogWriter)"
}
if (-not [string]::IsNullOrWhiteSpace($settings.commerce)) {
    $env:ConnectionStrings__CommerceWriter = "$base;Username=sahulat_api_commerce;Password=$($settings.commerce)"
}
if (-not [string]::IsNullOrWhiteSpace($settings.admin)) {
    $env:ConnectionStrings__AdminWriter = "$base;Username=sahulat_api_admin;Password=$($settings.admin)"
}
$env:Frontend__Origin = $FrontendOrigin
$smtpPath=Join-Path $rootPath 'backend/.local-smtp.json'
$savedSmtpEnvironment=@{}
$env:MlServices__VoiceBaseUrl = "http://127.0.0.1:8001"
$env:ASPNETCORE_ENVIRONMENT = "Development"
Set-Item -Path Env:Logging__LogLevel__System.Net.Http.HttpClient -Value Warning
$env:Media__Provider = "Local"
$env:Media__Local__Root = Join-Path $rootPath "backend/.local-media"
$embeddingProcess = $null
$startedEmbedding = $false
$tokenPath = Join-Path $rootPath "backend/obj/local-runtime/fashionclip-api.token"

function Test-LoopbackPort([int]$port) {
    $probe = New-Object System.Net.Sockets.TcpClient
    try { return $probe.ConnectAsync("127.0.0.1", $port).Wait(500) }
    catch { return $false }
    finally { $probe.Dispose() }
}

function Test-FashionClipReady([string]$baseUrl, [string]$token) {
    try {
        $identity = Invoke-RestMethod -Uri "$baseUrl/api/v1/fashionclip/identity" `
            -Headers @{ Authorization = "Bearer $token" } -TimeoutSec 2
        return $identity.model -eq "fashionclip" -and $identity.dimension -eq 512
    }
    catch { return $false }
}

try {
    if (Test-LoopbackPort $Port) {
        if ($Container) { throw "Port $Port is already occupied; no running service was changed." }
        try {
            $ready = Invoke-RestMethod -Uri "http://localhost:$Port/health/ready" -TimeoutSec 2
            if ($ready.status -eq "ready") {
                Write-Host "Vendor API is already ready on http://localhost:$Port; leaving the running instance in place."
                return
            }
        }
        catch { }
    }
    if ($FashionClip) {
        if ([string]::IsNullOrWhiteSpace($settings.catalogWriter)) {
            throw "Live FashionCLIP requires the existing local catalog-writer configuration."
        }
        $pythonPath = Join-Path $rootPath "ml-pipeline/.venv/Scripts/python.exe"
        if (-not (Test-Path -LiteralPath $pythonPath -PathType Leaf)) {
            throw "The ml-pipeline Python environment is missing."
        }
        $env:FashionClipCatalog__Enabled = "true"
        $env:FashionClipCatalog__BaseUrl = "http://127.0.0.1:8766"
        $env:HF_HUB_OFFLINE = "1"
        $env:TRANSFORMERS_OFFLINE = "1"
        $logDirectory = Join-Path $rootPath "backend/obj/local-runtime"
        New-Item -ItemType Directory -Path $logDirectory -Force | Out-Null

        if (Test-LoopbackPort 8766) {
            if (-not (Test-Path -LiteralPath $tokenPath -PathType Leaf)) {
                throw @"
Port 8766 is already in use, but $($tokenPath) is missing.
Stop the existing FashionCLIP process or restart it through this launcher once so the local token file can be written.
"@
            }
            $env:FASHIONCLIP_CATALOG_API_TOKEN = (Get-Content -LiteralPath $tokenPath -Raw).Trim()
            $env:FashionClipCatalog__ApiToken = $env:FASHIONCLIP_CATALOG_API_TOKEN
            if (-not (Test-FashionClipReady $env:FashionClipCatalog__BaseUrl $env:FASHIONCLIP_CATALOG_API_TOKEN)) {
                throw @"
Port 8766 is in use, but the saved FashionCLIP token no longer matches that process.
Stop the process on 8766, delete $($tokenPath), and run this launcher again.
"@
            }
            Write-Host "Reusing FashionCLIP embeddings already listening on loopback port 8766."
        }
        else {
            $tokenBytes = New-Object byte[] 32
            $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
            try { $rng.GetBytes($tokenBytes) } finally { $rng.Dispose() }
            $env:FASHIONCLIP_CATALOG_API_TOKEN = [Convert]::ToBase64String($tokenBytes)
            $env:FashionClipCatalog__ApiToken = $env:FASHIONCLIP_CATALOG_API_TOKEN
            Set-Content -LiteralPath $tokenPath -Value $env:FASHIONCLIP_CATALOG_API_TOKEN -NoNewline -Encoding utf8
            $embeddingProcess = Start-Process -FilePath $pythonPath -WindowStyle Hidden -PassThru `
                -WorkingDirectory (Join-Path $rootPath "ml-pipeline") `
                -ArgumentList @("-m", "sahulat_visual.catalog_embeddings_cli", "--port", "8766") `
                -RedirectStandardOutput (Join-Path $logDirectory "fashionclip.stdout.log") `
                -RedirectStandardError (Join-Path $logDirectory "fashionclip.stderr.log")
            $startedEmbedding = $true
            $identity = $null
            $deadline = [DateTime]::UtcNow.AddMinutes(2)
            while ([DateTime]::UtcNow -lt $deadline) {
                if ($embeddingProcess.HasExited) {
                    throw "FashionCLIP exited during startup. See backend/obj/local-runtime/fashionclip.stderr.log."
                }
                try {
                    $identity = Invoke-RestMethod -Uri "$env:FashionClipCatalog__BaseUrl/api/v1/fashionclip/identity" `
                        -Headers @{ Authorization = "Bearer $env:FASHIONCLIP_CATALOG_API_TOKEN" } -TimeoutSec 2
                    break
                }
                catch { Start-Sleep -Seconds 1 }
            }
            if (-not $identity -or $identity.model -ne "fashionclip" -or $identity.dimension -ne 512) {
                throw "The pinned local FashionCLIP encoder did not become ready. No downloads were attempted."
            }
            Write-Host "Live FashionCLIP embeddings ready on loopback port 8766."
        }
    }
    if ($Container) {
        $env:ASPNETCORE_URLS = 'http://+:8080'
        $env:LocalRuntime__AllowDockerHostHttp = 'true'
        $env:MlServices__VoiceBaseUrl = 'http://host.docker.internal:8001'
        $env:Media__Local__Root = '/app/media'
        $env:FashionClipCatalog__Enabled = 'false'
        if ($FashionClip) {
            if ([string]::IsNullOrWhiteSpace($settings.catalogWriter) -or
                -not (Test-Path -LiteralPath $tokenPath -PathType Leaf)) {
                throw 'Existing FashionCLIP configuration is missing; no ML process will be launched by container mode.'
            }
            $env:FashionClipCatalog__ApiToken = (Get-Content -LiteralPath $tokenPath -Raw).Trim()
            if (-not (Test-FashionClipReady 'http://127.0.0.1:8766' $env:FashionClipCatalog__ApiToken)) {
                throw 'Existing FashionCLIP service is not ready; no running service was changed.'
            }
            $env:FashionClipCatalog__Enabled = 'true'
            $env:FashionClipCatalog__BaseUrl = 'http://host.docker.internal:8766'
        }
        $mediaPath = (Resolve-Path -LiteralPath (Join-Path $rootPath 'backend/.local-media')).Path
        $environmentArguments = @()
        foreach ($environmentName in @('ConnectionStrings__AssistantReader', 'ConnectionStrings__IdentityReader',
            'ConnectionStrings__RegistrationWriter', 'ConnectionStrings__CatalogWriter', 'ConnectionStrings__CommerceWriter',
            'ConnectionStrings__AdminWriter', 'Frontend__Origin', 'ASPNETCORE_ENVIRONMENT', 'ASPNETCORE_URLS',
            'LocalRuntime__AllowDockerHostHttp', 'MlServices__VoiceBaseUrl', 'Media__Provider', 'Media__Local__Root',
            'Logging__LogLevel__System.Net.Http.HttpClient', 'FashionClipCatalog__Enabled',
            'FashionClipCatalog__BaseUrl', 'FashionClipCatalog__ApiToken')) {
            if (-not [string]::IsNullOrWhiteSpace([Environment]::GetEnvironmentVariable($environmentName, 'Process'))) {
                $environmentArguments += @('--env', $environmentName)
            }
        }
        $restartPolicy = if ($Port -eq 5272) { 'unless-stopped' } else { 'no' }
        if(Test-Path -LiteralPath $smtpPath){
            $smtpConfig=Get-Content -LiteralPath $smtpPath -Raw | ConvertFrom-Json
            $smtpValues=@{Smtp__Enabled=[string][bool]$smtpConfig.Enabled}
            if($smtpConfig.Enabled){
                $secure=$smtpConfig.PasswordEncrypted | ConvertTo-SecureString
                $pointer=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
                try {
                    $smtpValues+=@{Smtp__Host=$smtpConfig.Host;Smtp__Port=[string]$smtpConfig.Port;
                    Smtp__Username=$smtpConfig.Username;Smtp__FromAddress=$smtpConfig.FromAddress;
                    Smtp__Password=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)}
                } finally {[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer);$secure.Dispose()}
            }
            foreach($key in $smtpValues.Keys){
                $savedSmtpEnvironment[$key]=[Environment]::GetEnvironmentVariable($key,'Process')
                [Environment]::SetEnvironmentVariable($key,$smtpValues[$key],'Process')
                $environmentArguments+=@('--env',$key)
            }
        }
        & docker run --detach --name "sahulat-api-$Port" --restart $restartPolicy `
            --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges `
            --publish "127.0.0.1:${Port}:8080" --publish "[::1]:${Port}:8080" `
            --mount "type=bind,source=$mediaPath,target=/app/media" `
            @environmentArguments $Image | Out-Null
        if ($LASTEXITCODE -ne 0) { throw 'Container startup failed; no prior service was stopped by this launcher.' }
        # A detached backend needs its local encoder after this launcher returns.
        $startedEmbedding = $false
        Write-Output "Fresh API container started on http://localhost:$Port (image $Image). Verify /health/ready and the catalog contract."
        return
    }
    if ($UseReputedBin) {
        if (-not (Test-Path -LiteralPath $reputedApiExe -PathType Leaf)) {
            throw "Reputed API build is missing. Publish once while Smart App Control allows execution, or temporarily evaluate Windows policy for local builds."
        }
        Write-Warning "Using the cached vendor-platform API build at $reputedApiDir. Rebuild there after code changes."
        Push-Location $reputedApiDir
        try {
            & $reputedApiExe --urls "http://localhost:$Port"
            if ($LASTEXITCODE -ne 0) { throw "Vendor API exited with an error." }
        }
        finally { Pop-Location }
    }
    else {
        & dotnet run --project (Join-Path $rootPath "backend/src/SahulatAI.Api/SahulatAI.Api.csproj") --no-launch-profile --urls "http://localhost:$Port"
        if ($LASTEXITCODE -ne 0) { throw "Vendor API exited with an error." }
    }
}
finally {
    foreach($key in $savedSmtpEnvironment.Keys){[Environment]::SetEnvironmentVariable($key,$savedSmtpEnvironment[$key],'Process')}
    if ($Container) {
        foreach ($containerVariable in @('ASPNETCORE_URLS', 'LocalRuntime__AllowDockerHostHttp',
            'FashionClipCatalog__Enabled', 'FashionClipCatalog__BaseUrl', 'FashionClipCatalog__ApiToken')) {
            Remove-Item "Env:$containerVariable" -ErrorAction SilentlyContinue
        }
    }
    if ($startedEmbedding -and $embeddingProcess -and -not $embeddingProcess.HasExited) {
        Stop-Process -Id $embeddingProcess.Id -ErrorAction SilentlyContinue
    }
    if ($FashionClip) {
        foreach ($name in @("FASHIONCLIP_CATALOG_API_TOKEN", "FashionClipCatalog__Enabled",
            "FashionClipCatalog__BaseUrl", "FashionClipCatalog__ApiToken", "HF_HUB_OFFLINE", "TRANSFORMERS_OFFLINE")) {
            Remove-Item "Env:$name" -ErrorAction SilentlyContinue
        }
    }
    Remove-Item Env:ConnectionStrings__AssistantReader -ErrorAction SilentlyContinue
    Remove-Item Env:ConnectionStrings__IdentityReader -ErrorAction SilentlyContinue
    Remove-Item Env:ConnectionStrings__CatalogWriter -ErrorAction SilentlyContinue
    Remove-Item Env:ConnectionStrings__RegistrationWriter -ErrorAction SilentlyContinue
    Remove-Item Env:ConnectionStrings__CommerceWriter -ErrorAction SilentlyContinue
    Remove-Item Env:ConnectionStrings__AdminWriter -ErrorAction SilentlyContinue
    Remove-Item Env:Frontend__Origin -ErrorAction SilentlyContinue
    Remove-Item Env:MlServices__VoiceBaseUrl -ErrorAction SilentlyContinue
    Remove-Item Env:ASPNETCORE_ENVIRONMENT -ErrorAction SilentlyContinue
    Remove-Item Env:Logging__LogLevel__System.Net.Http.HttpClient -ErrorAction SilentlyContinue
    Remove-Item Env:Media__Provider -ErrorAction SilentlyContinue
    Remove-Item Env:Media__Local__Root -ErrorAction SilentlyContinue
}
