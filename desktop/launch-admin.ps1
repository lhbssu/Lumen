$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$exe = Join-Path $root "electron\electron.exe"
$app = Join-Path $root "app"
Start-Process -FilePath $exe -ArgumentList ('"' + $app + '"') -Verb RunAs
