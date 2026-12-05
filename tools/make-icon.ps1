$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$outDir = Join-Path $PSScriptRoot '..\src\Assets'
$outDir = [IO.Path]::GetFullPath($outDir)
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

function New-LumenBitmap([int]$size) {
    $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.Clear([System.Drawing.Color]::Transparent)

    $s = [single]$size
    $r = $s * 0.225
    $pad = $s * 0.035
    $rect = New-Object System.Drawing.RectangleF($pad, $pad, ($s - 2 * $pad), ($s - 2 * $pad))
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $d = $r * 2
    $path.AddArc($rect.X, $rect.Y, $d, $d, 180, 90)
    $path.AddArc(($rect.Right - $d), $rect.Y, $d, $d, 270, 90)
    $path.AddArc(($rect.Right - $d), ($rect.Bottom - $d), $d, $d, 0, 90)
    $path.AddArc($rect.X, ($rect.Bottom - $d), $d, $d, 90, 90)
    $path.CloseFigure()

    $bgBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
        (New-Object System.Drawing.PointF(0, 0)),
        (New-Object System.Drawing.PointF($s, $s)),
        ([System.Drawing.Color]::FromArgb(255, 24, 25, 29)),
        ([System.Drawing.Color]::FromArgb(255, 5, 6, 8)))
    $g.FillPath($bgBrush, $path)

    $borderPen = New-Object System.Drawing.Pen(([System.Drawing.Color]::FromArgb(46, 255, 255, 255)), [single]([Math]::Max(1, $s * 0.006)))
    $g.DrawPath($borderPen, $path)

    $cx = $s / 2
    $cy = $s / 2
    $ringR = $s * 0.255
    $ringW = $s * 0.075
    $ringRect = New-Object System.Drawing.RectangleF(($cx - $ringR), ($cy - $ringR), ($ringR * 2), ($ringR * 2))
    $ringBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
        (New-Object System.Drawing.PointF(($cx - $ringR), ($cy - $ringR))),
        (New-Object System.Drawing.PointF(($cx + $ringR), ($cy + $ringR))),
        ([System.Drawing.Color]::FromArgb(255, 255, 255, 255)),
        ([System.Drawing.Color]::FromArgb(255, 92, 97, 105)))
    $ringPen = New-Object System.Drawing.Pen($ringBrush, [single]$ringW)
    $g.DrawEllipse($ringPen, $ringRect)

    $orbR = $s * 0.128
    $orbRect = New-Object System.Drawing.RectangleF(($cx - $orbR), ($cy - $orbR), ($orbR * 2), ($orbR * 2))
    $orbPath = New-Object System.Drawing.Drawing2D.GraphicsPath
    $orbPath.AddEllipse($orbRect)
    $orbBrush = New-Object System.Drawing.Drawing2D.PathGradientBrush($orbPath)
    $orbBrush.CenterColor = [System.Drawing.Color]::FromArgb(255, 255, 255, 255)
    $orbBrush.SurroundColors = @([System.Drawing.Color]::FromArgb(255, 156, 162, 172))
    $orbBrush.CenterPoint = New-Object System.Drawing.PointF(($cx - $orbR * 0.28), ($cy - $orbR * 0.35))
    $g.FillEllipse($orbBrush, $orbRect)

    $rimPen = New-Object System.Drawing.Pen(([System.Drawing.Color]::FromArgb(190, 255, 255, 255)), [single]([Math]::Max(0.7, $s * 0.005)))
    $g.DrawEllipse($rimPen, $orbRect)

    if ($size -ge 48) {
        $hlR = $s * 0.042
        $hlRect = New-Object System.Drawing.RectangleF(($cx - $orbR * 0.35 - $hlR), ($cy - $orbR * 0.42 - $hlR), ($hlR * 2), ($hlR * 2))
        $hlBrush = New-Object System.Drawing.SolidBrush(([System.Drawing.Color]::FromArgb(235, 255, 255, 255)))
        $g.FillEllipse($hlBrush, $hlRect)
        $hlBrush.Dispose()
    }

    $g.Dispose()
    $bgBrush.Dispose()
    $borderPen.Dispose()
    $ringBrush.Dispose()
    $ringPen.Dispose()
    $orbBrush.Dispose()
    $orbPath.Dispose()
    $rimPen.Dispose()
    $path.Dispose()
    return $bmp
}

# Save the large preview PNG.
$preview = New-LumenBitmap 1024
$preview.Save((Join-Path $outDir 'lumen-1024.png'), [System.Drawing.Imaging.ImageFormat]::Png)
$preview.Dispose()

$sizes = @(16, 24, 32, 48, 64, 128, 256)
$pngs = @()
foreach ($size in $sizes) {
    $bmp = New-LumenBitmap $size
    $ms = New-Object System.IO.MemoryStream
    $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    $pngs += ,@($size, $ms.ToArray())
    $bmp.Dispose()
    $ms.Dispose()
}

$icoPath = Join-Path $outDir 'lumen.ico'
$fs = [System.IO.File]::Create($icoPath)
$bw = New-Object System.IO.BinaryWriter($fs)
$bw.Write([UInt16]0)
$bw.Write([UInt16]1)
$bw.Write([UInt16]$pngs.Count)
$offset = 6 + 16 * $pngs.Count
foreach ($entry in $pngs) {
    $size = [int]$entry[0]
    $data = [byte[]]$entry[1]
    $dim = [byte]$(if ($size -ge 256) { 0 } else { $size })
    $bw.Write($dim)
    $bw.Write($dim)
    $bw.Write([byte]0)
    $bw.Write([byte]0)
    $bw.Write([UInt16]1)
    $bw.Write([UInt16]32)
    $bw.Write([UInt32]$data.Length)
    $bw.Write([UInt32]$offset)
    $offset += $data.Length
}
foreach ($entry in $pngs) {
    $bw.Write([byte[]]$entry[1])
}
$bw.Flush()
$bw.Close()
$fs.Close()

Write-Host "Wrote $icoPath"
