# Generates Monopoly PNG icons (512, 192, 180, 32) with System.Drawing — no external tools required.
Add-Type -AssemblyName System.Drawing

function C([string]$hex, [int]$alpha = 255) {
  $col = [System.Drawing.ColorTranslator]::FromHtml($hex)
  return [System.Drawing.Color]::FromArgb($alpha, $col.R, $col.G, $col.B)
}

function New-RoundRectPath([float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $r * 2
  $path.AddArc($x, $y, $d, $d, 180, 90)
  $path.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $path.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $path.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $path.CloseFigure()
  return $path
}

function New-MonopolyIcon([int]$size, [string]$outPath) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
  $scale = $size / 512.0
  $g.ScaleTransform($scale, $scale)

  # Deep green felt background
  $rect = New-Object System.Drawing.Rectangle 0, 0, 512, 512
  $bg = New-Object System.Drawing.Drawing2D.LinearGradientBrush $rect, (C '#1f553c'), (C '#071a12'), 58
  $g.FillRectangle($bg, $rect)

  # Gold inner frame
  $framePath = New-RoundRectPath 26 26 460 460 96
  $framePen = New-Object System.Drawing.Pen (C '#e9c25a' 150), 8
  $g.DrawPath($framePen, $framePath)

  # Tilted title-deed card
  $state = $g.Save()
  $g.TranslateTransform(256, 250)
  $g.RotateTransform(-7)
  $g.TranslateTransform(-256, -250)

  $shadowBrush = New-Object System.Drawing.SolidBrush (C '#000000' 90)
  $shadowPath = New-RoundRectPath 126 102 276 328 18
  $g.FillPath($shadowBrush, $shadowPath)

  $cardPath = New-RoundRectPath 118 92 276 328 18
  $cardBrush = New-Object System.Drawing.SolidBrush (C '#f8f1df')
  $g.FillPath($cardBrush, $cardPath)
  $cardPen = New-Object System.Drawing.Pen (C '#17140f'), 10
  $g.DrawPath($cardPen, $cardPath)

  # Red header band
  $bandRect = New-Object System.Drawing.Rectangle 123, 97, 266, 42
  $bandBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush $bandRect, (C '#e0323e'), (C '#a80f1b'), 90
  $bandPath = New-RoundRectPath 123 97 266 42 12
  $g.FillPath($bandBrush, $bandPath)
  $squareBrush = New-Object System.Drawing.SolidBrush (C '#b51522')
  $g.FillRectangle($squareBrush, 123, 125, 266, 14)
  $g.DrawLine((New-Object System.Drawing.Pen (C '#17140f'), 4), 123, 139, 389, 139)

  $center = New-Object System.Drawing.StringFormat
  $center.Alignment = [System.Drawing.StringAlignment]::Center
  $center.LineAlignment = [System.Drawing.StringAlignment]::Center

  $bandFont = New-Object System.Drawing.Font 'Georgia', 34, ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
  $creamBrush = New-Object System.Drawing.SolidBrush (C '#fff8e8')
  $g.DrawString('MONOPOLY', $bandFont, $creamBrush, (New-Object System.Drawing.RectangleF 123, 95, 266, 44), $center)

  $titleFont = New-Object System.Drawing.Font 'Georgia', 31, ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
  $inkBrush = New-Object System.Drawing.SolidBrush (C '#1b1712')
  $g.DrawString('BOARDWALK', $titleFont, $inkBrush, (New-Object System.Drawing.RectangleF 128, 178, 256, 44), $center)

  $linePen = New-Object System.Drawing.Pen (C '#1b1712'), 4
  $g.DrawLine($linePen, 160, 226, 352, 226)

  $mutedBrush = New-Object System.Drawing.SolidBrush (C '#8a7d68')
  $rowWidths = @(132, 118, 140, 104)
  for ($i = 0; $i -lt 4; $i++) {
    $rp = New-RoundRectPath 160 (246 + $i * 26) $rowWidths[$i] 10 4
    $g.FillPath($mutedBrush, $rp)
  }

  # Houses + hotel row
  $houseBrush = New-Object System.Drawing.SolidBrush (C '#1f8a4c')
  $hotelBrush = New-Object System.Drawing.SolidBrush (C '#c8102e')
  $smallPen = New-Object System.Drawing.Pen (C '#17140f'), 3
  for ($i = 0; $i -lt 4; $i++) {
    $hx = 160 + $i * 28
    $hp = New-RoundRectPath $hx 354 19 18 2
    $g.FillPath($houseBrush, $hp)
    $g.DrawPath($smallPen, $hp)
  }
  $hotelPath = New-RoundRectPath 272 350 64 24 3
  $g.FillPath($hotelBrush, $hotelPath)
  $g.DrawPath($smallPen, $hotelPath)

  $g.Restore($state)

  # Gold coin with dollar sign
  $coinRect = New-Object System.Drawing.RectangleF 298, 298, 168, 168
  $coinBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush $coinRect, (C '#fbe9a8'), (C '#bd8a2c'), 90
  $coinPen = New-Object System.Drawing.Pen (C '#17140f'), 10
  $g.FillEllipse($coinBrush, 298, 298, 168, 168)
  $g.DrawEllipse($coinPen, 298, 298, 168, 168)
  $innerPen = New-Object System.Drawing.Pen (C '#fff3c9' 165), 4
  $g.DrawEllipse($innerPen, 315, 315, 134, 134)

  $coinFont = New-Object System.Drawing.Font 'Georgia', 104, ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
  $coinInk = New-Object System.Drawing.SolidBrush (C '#5a3a0c')
  $g.DrawString('$', $coinFont, $coinInk, (New-Object System.Drawing.RectangleF 298, 310, 168, 146), $center)

  $g.Dispose()
  $outDir = Split-Path -Parent $outPath
  if (-not (Test-Path $outDir)) { New-Item -ItemType Directory -Path $outDir | Out-Null }
  $bmp.Save($outPath, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
  Write-Host "Wrote $outPath"
}

$root = Split-Path -Parent $PSScriptRoot
New-MonopolyIcon 512 (Join-Path $root 'icons\icon-512.png')
New-MonopolyIcon 192 (Join-Path $root 'icons\icon-192.png')
New-MonopolyIcon 180 (Join-Path $root 'icons\apple-touch-icon.png')
New-MonopolyIcon 32  (Join-Path $root 'icons\favicon-32.png')
