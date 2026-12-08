$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
$secret = Read-Host "Paste the temporary Ripple Appwrite API key (hidden)" -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
try {
    $env:RIPPLE_SETUP_KEY = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
    node scripts/setup-appwrite.mjs
    if ($LASTEXITCODE -ne 0) { throw "Setup did not finish. Send only the error text, never the API key." }
} finally {
    Remove-Item Env:\RIPPLE_SETUP_KEY -ErrorAction SilentlyContinue
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
    $secret.Dispose()
}
