param(
    [Parameter(Mandatory)]
    [ValidateSet('Database', 'Api', 'Frontend', 'ReleaseFrontend', 'Admin', 'Embedding')]
    [string]$Mode,

    [switch]$Voice,

    [switch]$FashionClip
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$preview = Join-Path $root 'backend/obj/sahulat-completion-preview'
$pg = Join-Path $env:ProgramFiles 'PostgreSQL/18/bin'
$data = Join-Path $preview 'pgdata'
$scratchFile = Join-Path $preview 'scratch.private.json'
$connectionsFile = Join-Path $preview 'connections.private.json'
$adminFile = Join-Path $preview 'admin.private.json'
$embeddingTokenFile = Join-Path $preview 'embedding-token.private.txt'
$database = 'sahulat_completion_preview'
$admin = 'completion_admin'
$port = 55437
$webUrl = 'http://127.0.0.1:3023'
$apiUrl = 'http://127.0.0.1:5283'
$embeddingUrl = 'http://127.0.0.1:8767'

function New-PreviewSecret {
    [Guid]::NewGuid().ToString('N') + [Guid]::NewGuid().ToString('N')
}

function Get-ScratchConfig {
    $state = Get-Content -Raw -LiteralPath $scratchFile | ConvertFrom-Json
    if ($state.host -ne '127.0.0.1' -or $state.port -ne $port -or $state.database -ne $database -or $state.admin -ne $admin) {
        throw 'The preview specification must point to the isolated completion database.'
    }
    $state
}

function Invoke-ScratchSql {
    param([string[]]$Arguments, [string[]]$Commands)
    $psql = Join-Path $pg 'psql.exe'
    $connection = @('-X', '-w', '-q', '-h', '127.0.0.1', '-p', "$port", '-U', $admin, '-d', $database, '-v', 'ON_ERROR_STOP=1')
    if ($Commands) { $Commands | & $psql @connection @Arguments }
    else { & $psql @connection @Arguments }
    if ($LASTEXITCODE -ne 0) { throw 'A preview PostgreSQL operation failed.' }
}

switch ($Mode) {
    'Database' {
        New-Item -ItemType Directory -Path $preview -Force | Out-Null
        if (-not (Test-Path -LiteralPath $scratchFile)) {
            if (Test-Path -LiteralPath $data) { throw 'A scratch cluster exists without its preview specification.' }
            $password = New-PreviewSecret
            $passwordFile = Join-Path $preview '.init-password'
            try {
                [IO.File]::WriteAllText($passwordFile, $password + [Environment]::NewLine, [Text.Encoding]::ASCII)
                & (Join-Path $pg 'initdb.exe') -D $data -U $admin -A scram-sha-256 "--pwfile=$passwordFile" --no-instructions --encoding=UTF8 --locale=C
                if ($LASTEXITCODE -ne 0) { throw 'Could not initialize the scratch PostgreSQL cluster.' }
            } finally { Remove-Item -LiteralPath $passwordFile -ErrorAction SilentlyContinue }
            @{ host = '127.0.0.1'; port = $port; database = $database; admin = $admin; adminPassword = $password } |
                ConvertTo-Json | Set-Content -LiteralPath $scratchFile -Encoding Ascii
        }
        $config = Get-ScratchConfig
        $pgCtl = Join-Path $pg 'pg_ctl.exe'
        & $pgCtl -D $data status | Out-Null
        if ($LASTEXITCODE -ne 0) {
            & $pgCtl -D $data -l (Join-Path $preview 'postgres.log') -o "-h 127.0.0.1 -p $port" -w start
            if ($LASTEXITCODE -ne 0) { throw 'Could not start the isolated PostgreSQL listener.' }
        }
        $previousPassword = $env:PGPASSWORD
        $env:PGPASSWORD = $config.adminPassword
        try {
            & (Join-Path $PSScriptRoot 'apply-platform-migrations.ps1') -Local -Apply -HostName 127.0.0.1 -Port $port -DatabaseName $database -AdminUser $admin
            foreach ($provisioning in @('vendor_assistant_reader', 'vendor_identity_reader', 'vendor_registration_writer',
                  'vendor_catalog_writer', 'commerce_runtime', 'admin_runtime', 'cart_runtime', 'commerce_offer_owner_read',
                  'order_experience_runtime', 'controlled_offers_runtime', 'account_notifications_runtime', 'auth_recovery_runtime')) {
                Invoke-ScratchSql -Arguments @('-f', (Join-Path $root "backend/database/provisioning/$provisioning.sql"))
            }
            Invoke-ScratchSql -Arguments @('-f', (Join-Path $root 'backend/database/seeds/initial_apparel_categories.sql'))
            if (-not (Test-Path -LiteralPath $connectionsFile)) {
                $roles = [ordered]@{
                    AssistantReader = 'sahulat_assistant_reader'; IdentityReader = 'sahulat_identity_reader'
                    RegistrationWriter = 'sahulat_registration_writer'; CatalogWriter = 'sahulat_catalog_writer'
                    CommerceWriter = 'sahulat_commerce_runtime'; AdminWriter = 'sahulat_admin_runtime'
                }
                $connections = [ordered]@{}
                $commands = foreach ($capability in $roles.GetEnumerator()) {
                    $login = 'completion_' + $capability.Key.ToLowerInvariant()
                    $secret = New-PreviewSecret
                    $connections[$capability.Key] = "Host=127.0.0.1;Port=$port;Database=$database;Username=$login;Password=$secret"
                    $exists = Invoke-ScratchSql -Arguments @('-At', '-c', "SELECT 1 FROM pg_roles WHERE rolname = '$login'")
                    if (-not $exists) { "CREATE ROLE $login;" }
                    "ALTER ROLE $login LOGIN PASSWORD '$secret' NOSUPERUSER NOCREATEDB NOCREATEROLE; GRANT $($capability.Value) TO $login;"
                }
                Invoke-ScratchSql -Commands $commands
                $connections | ConvertTo-Json | Set-Content -LiteralPath $connectionsFile -Encoding Ascii
            }
        } finally { $env:PGPASSWORD = $previousPassword }
    }
    'Embedding' {
        Get-ScratchConfig | Out-Null
        if (-not (Test-Path -LiteralPath $embeddingTokenFile)) {
            New-PreviewSecret | Set-Content -LiteralPath $embeddingTokenFile -NoNewline -Encoding Ascii
        }
        $env:FASHIONCLIP_CATALOG_API_TOKEN = (Get-Content -Raw -LiteralPath $embeddingTokenFile).Trim()
        $env:HF_HUB_OFFLINE = '1'
        $env:TRANSFORMERS_OFFLINE = '1'
        Push-Location (Join-Path $root 'ml-pipeline')
        try {
            & .\.venv\Scripts\python.exe -m sahulat_visual.catalog_embeddings_cli --host 127.0.0.1 --port 8767
            exit $LASTEXITCODE
        } finally { Pop-Location }
    }
    'Api' {
        Get-ScratchConfig | Out-Null
        $connections = Get-Content -Raw -LiteralPath $connectionsFile | ConvertFrom-Json
        foreach ($entry in $connections.PSObject.Properties) {
            $connection = [System.Data.Common.DbConnectionStringBuilder]::new()
            $connection.set_ConnectionString($entry.Value)
            if ($connection.get_Item('Host') -ne '127.0.0.1' -or $connection.get_Item('Port') -ne "$port" -or
                $connection.get_Item('Database') -ne $database -or $connection.get_Item('Username') -ne ('completion_' + $entry.Name.ToLowerInvariant())) {
                throw 'The completion API requires the isolated runtime logins.'
            }
            [Environment]::SetEnvironmentVariable("ConnectionStrings__$($entry.Name)", $entry.Value, 'Process')
        }
        $env:ASPNETCORE_ENVIRONMENT = 'Development'
        $env:ASPNETCORE_URLS = $apiUrl
        $env:Frontend__Origin = $webUrl
        $env:MlServices__VoiceBaseUrl = if ($Voice) { 'http://127.0.0.1:8001' } else { '' }
        $env:FashionClipCatalog__Enabled = if ($FashionClip) { 'true' } else { 'false' }
        if ($FashionClip) {
            $env:FashionClipCatalog__BaseUrl = $embeddingUrl
            $env:FashionClipCatalog__ApiToken = (Get-Content -Raw -LiteralPath $embeddingTokenFile).Trim()
        }
        $env:Media__Provider = 'Local'
        $env:Media__Local__Root = Join-Path $preview 'media'
        New-Item -ItemType Directory -Path $env:Media__Local__Root -Force | Out-Null
        $project = Join-Path $root 'backend/src/SahulatAI.Api/SahulatAI.Api.csproj'
        $artifacts = Join-Path $root 'backend/bin/sahulat-completion'
        & dotnet build $project --artifacts-path $artifacts --nologo
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
        & dotnet (Join-Path $artifacts 'bin/SahulatAI.Api/debug/SahulatAI.Api.dll')
        exit $LASTEXITCODE
    }
    { $_ -in @('Frontend', 'ReleaseFrontend') } {
        Get-ScratchConfig | Out-Null
        $env:NEXT_PUBLIC_BACKEND_URL = $apiUrl
        $env:NEXT_PUBLIC_FASHIONCLIP_PILOT = '0'
        $env:NEXT_PUBLIC_FASHIONCLIP_CATALOG_ENABLED = if ($FashionClip) { '1' } else { '0' }
        $env:NEXT_PUBLIC_LEGACY_IMAGE_SEARCH_ENABLED = '0'
        $env:NEXT_PUBLIC_EXPERIMENTAL_PASHTO = '0'
        Push-Location (Join-Path $root 'frontend')
        try {
            if ($Mode -eq 'ReleaseFrontend') {
                $env:SAHULAT_FRONTEND_PREVIEW = '0'
                $env:SAHULAT_COMPLETION_RELEASE = '1'
                & npm.cmd run build
                if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
                & npm.cmd run start -- --hostname 127.0.0.1 --port 3023
            } else {
                $env:SAHULAT_COMPLETION_RELEASE = '0'
                $env:SAHULAT_FRONTEND_PREVIEW = '1'
                & npm.cmd run dev -- --hostname 127.0.0.1 --port 3023
            }
            exit $LASTEXITCODE
        } finally { Pop-Location }
    }
    'Admin' {
        $config = Get-ScratchConfig
        if (Test-Path -LiteralPath $adminFile) { Write-Output 'Preview admin already provisioned.'; break }
        $email = 'completion-preview-admin@example.invalid'
        $account = @{ email = $email; password = New-PreviewSecret; displayName = 'Completion Preview Admin' }
        $previousPassword = $env:PGPASSWORD
        $env:PGPASSWORD = $config.adminPassword
        try {
            $registered = Invoke-WebRequest -UseBasicParsing "$apiUrl/api/v1/auth/customer-registrations" -Method POST `
                -Headers @{ Origin = $webUrl } -ContentType 'application/json' -Body ($account | ConvertTo-Json -Compress)
            if ([int]$registered.StatusCode -ne 202) { throw 'Preview admin registration failed.' }
            $role = Invoke-ScratchSql -Arguments @('-At') -Commands @(
                "INSERT INTO iam.user_roles (user_id, role, status) SELECT id,'platform_admin','active' FROM iam.users WHERE lower(email) = '$email' RETURNING role;"
            )
            if ($role -ne 'platform_admin') { throw 'The admin account was not created in the scratch database.' }
            $account | ConvertTo-Json | Set-Content -LiteralPath $adminFile -Encoding Ascii
        } finally { $env:PGPASSWORD = $previousPassword }
    }
}
