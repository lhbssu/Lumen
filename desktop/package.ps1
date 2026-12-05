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
  & npm.cmd ci --no-audit --no-fund --loglevel=error
  if ($LASTEXITCODE -ne 0) { throw "npm ci failed." }
  & npm.cmd test
  if ($LASTEXITCODE -ne 0) { throw "Unit tests failed." }
  & (Join-Path $root "build.ps1")
  if ($LASTEXITCODE -ne 0) { throw "UI build failed." }
  & (Join-Path $app "node_modules\.bin\electron-builder.cmd") --win portable --x64
  if ($LASTEXITCODE -ne 0) { throw "electron-builder failed." }
  $artifacts = Get-ChildItem (Join-Path $root "release") -File | Where-Object { $_.Extension -in ".exe", ".yml" -and $_.LastWriteTime -gt (Get-Date).AddHours(-1) }
  $sbom = [ordered]@{
    name = "Lumen"; version = (Get-Content (Join-Path $app "package.json") -Raw | ConvertFrom-Json).version;
    generatedAt = (Get-Date).ToUniversalTime().ToString("o"); platform = "win32-x64";
    components = @(
      @{ name = "Electron"; version = "45.6.1"; source = "desktop/electron" },
      @{ name = "OpenVPN"; version = "2.7.10"; source = "app/resources/openvpn"; license = "see resources/openvpn/license.txt" }
    )
  }
  $sbom | ConvertTo-Json -Depth 5 | Set-Content (Join-Path $root "release\sbom.json") -Encoding utf8
  $artifacts | Get-FileHash -Algorithm SHA256 | ForEach-Object { "$(Split-Path $_.Path -Leaf) $($_.Hash.ToLower())" } | Set-Content (Join-Path $root "release\SHA256SUMS.txt") -Encoding ascii
} finally {
  Pop-Location
}

Write-Host "Artifacts:"
Get-ChildItem (Join-Path $root "release") | Select-Object Name, Length, LastWriteTime
