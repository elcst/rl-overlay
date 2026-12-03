# Cree "Rocket League + Overlay" et "Historique RL" sur le Bureau.
$bureau = [Environment]::GetFolderPath('Desktop')
$ws = New-Object -ComObject WScript.Shell
$icone = 'C:\Program Files\Epic Games\rocketleague\Binaries\Win64\RocketLeague.exe'

function Raccourci($nom, $vbs, $icon) {
  $s = $ws.CreateShortcut((Join-Path $bureau "$nom.lnk"))
  $s.TargetPath = Join-Path $env:WINDIR 'System32\wscript.exe'
  $s.Arguments = '"' + (Join-Path $PSScriptRoot $vbs) + '"'
  $s.WorkingDirectory = $PSScriptRoot
  if ($icon) { $s.IconLocation = $icon }
  $s.Save()
}

if (Test-Path $icone) { $ico = "$icone,0" } else { $ico = $null }
Raccourci 'Rocket League + Overlay' 'Jouer.vbs' $ico

$electron = Join-Path $PSScriptRoot 'node_modules\electron\dist\electron.exe'
if (Test-Path $electron) { $icoH = "$electron,0" } else { $icoH = $null }
Raccourci 'Historique RL' 'Historique.vbs' $icoH

Write-Host ''
Write-Host 'Raccourcis "Rocket League + Overlay" et "Historique RL" crees sur le Bureau.'
