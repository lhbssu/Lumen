$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$fx = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319"
$src = Join-Path $root src
$obj = New-Item -ItemType Directory -Force -Path "$src\obj"
$output = Join-Path $root 'dist\wpf-preview'
$buildExe = Join-Path $src 'bin\Release\LumenVPN.exe'
$outputExe = Join-Path $output 'LumenVPN.exe'
$running = Get-Process LumenVPN -ErrorAction SilentlyContinue | Where-Object { $_.Path -in @($buildExe, $outputExe) }
if ($running) { throw 'Close the LumenVPN WPF preview before building.' }
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = "$obj\openvpn.zip"
if (Test-Path $zip) { Remove-Item $zip }
[IO.Compression.ZipFile]::CreateFromDirectory("$root\desktop\app\resources\openvpn",$zip)
& "$fx\MSBuild.exe" "$src\LumenVPN.csproj" /nologo /v:minimal /p:Configuration=Release "/p:FrameworkPathOverride=$fx" "/p:TargetFrameworkRootPath=$fx" "/p:ReferencePath=$fx\WPF"
if ($LASTEXITCODE) { throw 'Native build failed.' }
New-Item -ItemType Directory -Force -Path $output | Out-Null
Copy-Item $buildExe $outputExe -Force
$launcher = Join-Path $output 'Start Lumen.vbs'
Get-Content (Join-Path $PSScriptRoot 'Start Lumen.vbs') -Raw -Encoding UTF8 | Set-Content $launcher -Encoding Unicode
$archive = Join-Path (Split-Path $output) 'Lumen-WPF-Preview-win-x64.zip'
Compress-Archive -LiteralPath $launcher,$outputExe,(Join-Path $root 'LICENSE') -DestinationPath $archive -CompressionLevel Optimal -Force
$hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $archive).Hash.ToLowerInvariant()
"$hash  $(Split-Path $archive -Leaf)" | Set-Content (Join-Path (Split-Path $output) 'Lumen-WPF-Preview-SHA256.txt') -Encoding ASCII
