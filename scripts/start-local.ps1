$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
$state = 'C:\RippleLocalData'
New-Item -ItemType Directory -Force $state | Out-Null
$env:GCLOUD_PROJECT='demo-ripple'
$env:GOOGLE_CLOUD_PROJECT='demo-ripple'
$env:JAVA_TOOL_OPTIONS='-Xmx2g'
$argsList=@('emulators:start','--project','demo-ripple','--config','firebase.local.json','--only','auth,firestore,storage,functions',"--export-on-exit=$state")
if(Test-Path (Join-Path $state 'firebase-export-metadata.json')){$argsList+= "--import=$state"}
& firebase.cmd @argsList
exit $LASTEXITCODE
