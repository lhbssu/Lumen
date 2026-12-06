$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
$sdk = "C:\Users\Administrator\AppData\Local\Temp\opencode\android-sdk"
$tools = "C:\Users\Administrator\AppData\Local\Temp\opencode"
$javaHome = "C:\Program Files\Microsoft\jdk-17.0.21.103-hotspot"
$work = Join-Path $tools "lumen-android"
# AGP/AIDL cannot read this repository's non-ASCII path on Windows, so build from an ASCII copy.
if (-not (Test-Path $work)) { New-Item -ItemType Directory -Force $work | Out-Null }
robocopy $root $work /E /XD ".git" ".gradle" ".idea" "build" /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw "robocopy failed with $LASTEXITCODE" }
@("sdk.dir=C\:\\Users\\Administrator\\AppData\\Local\\Temp\\opencode\\android-sdk") |
    Set-Content -Path (Join-Path $work "local.properties") -Encoding ASCII

$env:JAVA_HOME = $javaHome
$env:ANDROID_HOME = $sdk
$env:ANDROID_SDK_ROOT = $sdk
$env:HTTPS_PROXY = "http://127.0.0.1:10808"
$env:HTTP_PROXY = "http://127.0.0.1:10808"
$env:Path = "$javaHome\bin;$env:LOCALAPPDATA\Programs\Python\Python313;$tools\swigwin-4.3.1;$sdk\cmake\4.0.2\bin;$env:Path"
Set-Location $work
& (Join-Path $tools "gradle-9.7.1\bin\gradle.bat") ":main:assembleLumenOvpn2Debug" "--console=plain"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$apk = Join-Path $work "main\build\outputs\apk\lumenOvpn2\debug\main-lumen-ovpn2-debug.apk"
$release = Join-Path (Split-Path $root -Parent) "release"
New-Item -ItemType Directory -Force $release | Out-Null
$target = Join-Path $release "Lumen-Android-1.2.0-test.apk"
Copy-Item $apk $target -Force
$hash = (Get-FileHash $target -Algorithm SHA256).Hash.ToLower()
[IO.File]::WriteAllText((Join-Path $release "Lumen-Android-SHA256.txt"), "Lumen-Android-1.2.0-test.apk $hash", [Text.Encoding]::ASCII)
Write-Host "Built $target"
Write-Host "SHA256 $hash"


