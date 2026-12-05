$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$src = Join-Path $root "src"
$shell = [IO.File]::ReadAllText((Join-Path $src "shell.html"), [Text.Encoding]::UTF8)
$css = [IO.File]::ReadAllText((Join-Path $src "style.css"), [Text.Encoding]::UTF8)
$body = [IO.File]::ReadAllText((Join-Path $src "body.html"), [Text.Encoding]::UTF8)
$js = [IO.File]::ReadAllText((Join-Path $src "app.js"), [Text.Encoding]::UTF8)

# literal replacements only; CSS/JS may contain $ and backticks
$html = $shell.Replace("{{CSS}}", $css).Replace("{{BODY}}", $body).Replace("{{JS}}", $js)
$out = Join-Path $root "index.html"
[IO.File]::WriteAllText($out, $html, (New-Object System.Text.UTF8Encoding($false)))
Write-Host ("Built {0} ({1:N0} chars)" -f $out, $html.Length)
