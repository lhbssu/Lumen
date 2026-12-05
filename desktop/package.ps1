$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$app = Join-Path $root "app"
$nodeDir = "C:\Program Files\nodejs"
if (Test-Path (Join-Path $nodeDir "npm.cmd")) {
  $env:Path = "$nodeDir;$env:Path"
} else {
  throw "Node.js LTS is required to build the installer (winget install OpenJS.NodeJS.LTS)."
}

$env:ELECTRON_BUILDER_BINARIES_MIRROR = "https://npmmirror.com/mirrors/electron-builder-binaries/"
$env:ELECTRON_MIRROR = "https://npmmirror.com/mirrors/electron/"

Push-Location $app
try {
  & npm.cmd install --no-audit --no-fund --loglevel=error
  & (Join-Path $app "node_modules\.bin\electron-builder.cmd") --win portable --x64
  & (Join-Path $app "node_modules\.bin\electron-builder.cmd") --win nsis --x64
} finally {
  Pop-Location
}

Write-Host "Artifacts:"
Get-ChildItem (Join-Path $root "release") | Select-Object Name, Length, LastWriteTime
