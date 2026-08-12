Add-Type -AssemblyName System.Drawing
$fontsDir = "$PSScriptRoot\..\design\fonts"
$pfc = New-Object System.Drawing.Text.PrivateFontCollection
Get-ChildItem "$fontsDir\*.ttf" | ForEach-Object { $pfc.AddFontFile($_.FullName) }
$bmp = New-Object System.Drawing.Bitmap(1200, 420)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.Clear([System.Drawing.Color]::White)
$g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
$brush = [System.Drawing.Brushes]::Black
$y = 10
foreach ($fam in $pfc.Families) {
  $g.DrawString($fam.Name, (New-Object System.Drawing.Font("Arial", 14)), $brush, 10, $y)
  $y += 26
  $f = New-Object System.Drawing.Font($fam, 54, [System.Drawing.FontStyle]::Regular)
  $g.DrawString("НОВАЯ ИГРА НАСТРОЙКИ", $f, $brush, 10, $y)
  $y += 80
  $f2 = New-Object System.Drawing.Font($fam, 34, [System.Drawing.FontStyle]::Regular)
  $g.DrawString("микрофоны | звук  ЭКРАН ГОСТЕЙ", $f2, $brush, 10, $y)
  $y += 60
}
$g.Dispose()
$bmp.Save("$PSScriptRoot\..\tmp\specimen.png", [System.Drawing.Imaging.ImageFormat]::Png)
$bmp.Dispose()
"ok"
