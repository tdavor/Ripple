$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
$state = 'C:\RippleLocalData'
New-Item -ItemType Directory -Force $state | Out-Null
Write-Host 'Connect phones to the same trusted private network. Enter your PC IPv4 address in Ripple:'
Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -match '^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)' } | Select-Object InterfaceAlias,IPAddress | Format-Table -AutoSize
Write-Host 'Only auth (9099) and functions (5001) listen on LAN. Never forward these ports on your router.'
$env:GCLOUD_PROJECT='demo-ripple'
$env:GOOGLE_CLOUD_PROJECT='demo-ripple'
$env:JAVA_TOOL_OPTIONS='-Xmx2g'
$argsList=@('emulators:start','--project','demo-ripple','--config','firebase.local.json','--only','auth,firestore,storage,functions',"--export-on-exit=$state")
if(Test-Path (Join-Path $state 'firebase-export-metadata.json')){$argsList+= "--import=$state"}
& firebase.cmd @argsList
exit $LASTEXITCODE
