param()
$ErrorActionPreference='Stop'
$smtpPath=Join-Path (Split-Path -Parent $PSScriptRoot) 'backend/.local-smtp.json'
$smtpConfig=Get-Content -LiteralPath $smtpPath -Raw | ConvertFrom-Json
if($smtpConfig.Host -ne 'smtp.gmail.com' -or $smtpConfig.Port -ne 587){throw 'Unexpected configured Gmail endpoint'}
$names=@('SAHULAT_SMTP_HOST','SAHULAT_SMTP_USERNAME','SAHULAT_SMTP_PASSWORD')
$saved=@{};foreach($name in $names){$saved[$name]=[Environment]::GetEnvironmentVariable($name,'Process')}
$secure=$smtpConfig.PasswordEncrypted | ConvertTo-SecureString
$pointer=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
 $env:SAHULAT_SMTP_HOST=$smtpConfig.Host
 $env:SAHULAT_SMTP_USERNAME=$smtpConfig.Username
 $env:SAHULAT_SMTP_PASSWORD=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
 @'
import os, smtplib, ssl, sys
stage = 'connect'
try:
    with smtplib.SMTP(os.environ['SAHULAT_SMTP_HOST'], 587, timeout=15) as client:
        stage = 'greeting'
        client.ehlo()
        stage = 'STARTTLS'
        client.starttls(context=ssl.create_default_context())
        client.ehlo()
        stage = 'authentication'
        client.user = os.environ['SAHULAT_SMTP_USERNAME']
        client.password = os.environ['SAHULAT_SMTP_PASSWORD']
        client.auth('LOGIN', client.auth_login, initial_response_ok=False)
        stage = 'close'
    print('SMTP STARTTLS and authentication passed. No email sent.')
except Exception as error:
    print('SMTP check failed at ' + stage + ': ' + type(error).__name__ + (' ('+str(error.smtp_code)+')' if isinstance(getattr(error,'smtp_code',None),int) else ''))
    sys.exit(1)
'@ | python -
 $authenticated=$LASTEXITCODE -eq 0
 $smtpConfig | Add-Member -Force -NotePropertyName Enabled -NotePropertyValue $authenticated
 $smtpConfig | ConvertTo-Json | Set-Content -LiteralPath $smtpPath -Encoding UTF8
 if(-not $authenticated){throw 'Private SMTP authentication check failed; email recovery stays disabled'}
} finally {
 [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer);$secure.Dispose()
 foreach($name in $names){[Environment]::SetEnvironmentVariable($name,$saved[$name],'Process')}
}
