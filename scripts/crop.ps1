param([int]$x,[int]$y,[int]$w,[int]$h,[string]$out,[double]$zoom=1)
Add-Type -AssemblyName System.Drawing
$refPath = (Get-ChildItem "$PSScriptRoot\..\design\screens\*.png" | Select-Object -First 1).FullName
$src = [System.Drawing.Image]::FromFile($refPath)
$dst = New-Object System.Drawing.Bitmap([int]($w*$zoom), [int]($h*$zoom))
$g = [System.Drawing.Graphics]::FromImage($dst)
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g.DrawImage($src, (New-Object System.Drawing.Rectangle(0,0,[int]($w*$zoom),[int]($h*$zoom))), (New-Object System.Drawing.Rectangle($x,$y,$w,$h)), [System.Drawing.GraphicsUnit]::Pixel)
$g.Dispose()
$dst.Save("$PSScriptRoot\..\$out", [System.Drawing.Imaging.ImageFormat]::Png)
$dst.Dispose(); $src.Dispose()
"saved $out"
