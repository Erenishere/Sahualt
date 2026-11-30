param([string]$Email)
$smtpPath=Join-Path (Split-Path -Parent $PSScriptRoot) 'backend/.local-smtp.json'
if([string]::IsNullOrWhiteSpace($Email) -and (Test-Path -LiteralPath $smtpPath)){$Email=(Get-Content -LiteralPath $smtpPath -Raw | ConvertFrom-Json).Username}
if([string]::IsNullOrWhiteSpace($Email)){$Email=Read-Host 'Gmail sender address'}
$ErrorActionPreference='Stop'
try {$address=New-Object Net.Mail.MailAddress($Email)} catch {throw 'Enter a valid Gmail address'}
if($address.Address -ne $Email -or $Email -notmatch '@gmail\.com$'){throw 'Enter the Gmail address that owns the app password'}
$secret=Read-Host 'Gmail app password (hidden; do not paste it into chat)' -AsSecureString
try {
    $pointer=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
    try {$normalized=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) -replace '\s',''}
    finally {[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)}
    if($normalized -notmatch '^[a-zA-Z]{16}$'){throw 'Enter the 16-letter Gmail app password'}
    $normalizedSecure=ConvertTo-SecureString $normalized -AsPlainText -Force
    $normalized=$null
    try {$encrypted=$normalizedSecure | ConvertFrom-SecureString} finally {$normalizedSecure.Dispose()}
    $configuration=[ordered]@{Enabled=$false;Host='smtp.gmail.com';Port=587;Username=$Email;FromAddress=$Email;PasswordEncrypted=$encrypted}
    $path=Join-Path (Split-Path -Parent $PSScriptRoot) 'backend/.local-smtp.json'
    $configuration | ConvertTo-Json | Set-Content -LiteralPath $path -Encoding UTF8
    Write-Output 'Encrypted local SMTP configuration saved. No service was changed.'
} finally {$secret.Dispose()}
