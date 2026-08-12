. "$PSScriptRoot\measure-ref.ps1"
$refPath = (Get-ChildItem "$PSScriptRoot\..\design\screens\*.png" | Select-Object -First 1).FullName
[RefMeasure]::Load($refPath)
"NOVAYA bbox (x95..500,y212..380):"; [RefMeasure]::BBox(95,212,500,380,"dark",120)
"NOVAYA rows:"; [RefMeasure]::Bands(95,212,500,380,"dark",120,1)
"IGRA bbox (x95..790,y384..600):"; [RefMeasure]::BBox(95,384,790,600,"dark",120)
"IGRA cols wide:"; [RefMeasure]::Cols(95,384,790,600,"dark",120,1)
"NAST rows:"; [RefMeasure]::Bands(95,650,700,745,"dark",120,1)
"SUB1 rows:"; [RefMeasure]::Bands(95,738,700,800,"dark",150,1)
"EKRAN rows:"; [RefMeasure]::Bands(95,795,700,878,"dark",120,1)
"SUB2 rows:"; [RefMeasure]::Bands(95,876,700,940,"dark",150,1)
"SUB darkest color:"; [RefMeasure]::Darkest(101,745,360,772)
"BIG text darkest:"; [RefMeasure]::Darkest(101,400,700,570)
"SMALL caps darkest:"; [RefMeasure]::Darkest(101,690,460,730)
