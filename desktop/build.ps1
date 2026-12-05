$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$repo = Split-Path -Parent $root
$prototype = Join-Path $repo "prototype"
& (Join-Path $prototype "build.ps1")
$renderer = Join-Path $root "app\renderer"
Copy-Item (Join-Path $prototype "index.html") (Join-Path $renderer "index.html") -Force
# Keep the portable browser prototype self-contained, but do not ship inline
# JavaScript to the elevated Electron renderer. This allows a strict script CSP.
$html = [IO.File]::ReadAllText((Join-Path $renderer "index.html"), [Text.Encoding]::UTF8)
$match = [regex]::Match($html, '(?s)<script>\s*(.*?)\s*</script>')
if (-not $match.Success) { throw "Renderer inline script not found." }
[IO.File]::WriteAllText((Join-Path $renderer "app.js"), $match.Groups[1].Value, (New-Object System.Text.UTF8Encoding($false)))
$html = $html.Remove($match.Index, $match.Length).Insert($match.Index, '<script src="app.js"></script>')
$html = $html.Replace("script-src 'self' 'unsafe-inline'", "script-src 'self'")
$html = $html.Replace("Lumen · 设计原型", "Lumen")
[IO.File]::WriteAllText((Join-Path $renderer "index.html"), $html, (New-Object System.Text.UTF8Encoding($false)))
Copy-Item (Join-Path $repo "src\Assets\lumen.ico") (Join-Path $root "app\assets\lumen.ico") -Force
Write-Host "Lumen desktop renderer updated."
