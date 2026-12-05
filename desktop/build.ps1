$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$repo = Split-Path -Parent $root
$prototype = Join-Path $repo "prototype"
& (Join-Path $prototype "build.ps1")
Copy-Item (Join-Path $prototype "index.html") (Join-Path $root "app\renderer\index.html") -Force
Copy-Item (Join-Path $repo "src\Assets\lumen.ico") (Join-Path $root "app\assets\lumen.ico") -Force
Write-Host "Lumen desktop renderer updated."
