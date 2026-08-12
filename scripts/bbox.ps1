param([string]$img,[int]$x0=0,[int]$y0=0,[int]$x1=0,[int]$y1=0,[string]$kind="dark",[double]$thr=120)
. "$PSScriptRoot\measure-ref.ps1"
[RefMeasure]::Load((Resolve-Path $img).Path)
if ($x1 -le 0) { $x1 = [RefMeasure]::W }
if ($y1 -le 0) { $y1 = [RefMeasure]::H }
"size $([RefMeasure]::W)x$([RefMeasure]::H)"
"bbox: " + [RefMeasure]::BBox($x0,$y0,$x1,$y1,$kind,$thr)
"rows:"; [RefMeasure]::Bands($x0,$y0,$x1,$y1,$kind,$thr,1)
"cols:"; [RefMeasure]::Cols($x0,$y0,$x1,$y1,$kind,$thr,1)
