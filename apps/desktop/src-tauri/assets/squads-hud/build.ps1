<#
.SYNOPSIS
Builds squads_hud_icons_dir.vpk from src\panorama.

.DESCRIPTION
Compiles src\panorama with a Deadlock workshop tools install (resourcecompiler.exe), then
packs the compiled files with Source2Viewer-CLI. Writes only to the tools' addon staging
folders (removed afterwards) and to -OutDir. Never writes into the game folder.

Before a rebuild after a game update, refresh src\panorama\layout\hud.vxml from the game's
current pak01 (Source2Viewer-CLI -i <game>\game\citadel\pak01_dir.vpk
-f panorama/layout/hud.vxml_c -d -o <folder>), keep its <scripts> include of
squads_icons.vjs, then update the CRC and size in src-tauri/src/squads_hud.rs.

.PARAMETER ToolsRoot
Root of the Deadlock workshop tools: the folder holding game\bin\win64\resourcecompiler.exe.

.PARAMETER Source2Viewer
Path to Source2Viewer-CLI.exe.

.PARAMETER OutDir
Where the VPK is written. Defaults to this folder, replacing the bundled copy.
#>
param(
  [Parameter(Mandatory = $true)][string]$ToolsRoot,
  [Parameter(Mandatory = $true)][string]$Source2Viewer,
  [string]$OutDir = $PSScriptRoot
)
$ErrorActionPreference = 'Stop'
$addon = 'squads_icons'
$contentAddon = Join-Path $ToolsRoot "content\citadel_addons\$addon"
$gameAddon = Join-Path $ToolsRoot "game\citadel_addons\$addon"
$vpk = Join-Path $OutDir 'squads_hud_icons_dir.vpk'

Remove-Item -Recurse -Force $contentAddon, $gameAddon -ErrorAction SilentlyContinue
Copy-Item -Recurse (Join-Path $PSScriptRoot 'src\panorama') (Join-Path $contentAddon 'panorama')
$list = [IO.Path]::GetTempFileName()
Get-ChildItem (Join-Path $contentAddon 'panorama') -Recurse -File | ForEach-Object FullName | Set-Content $list
Push-Location (Join-Path $ToolsRoot 'game\bin\win64')
try {
  & .\resourcecompiler.exe -game citadel -addon $addon -fshallow -nop4 -consoleapp -toconsole -danger_mode_ignore_schema_mismatches -filelist $list
  if ($LASTEXITCODE -ne 0) { throw "resourcecompiler failed ($LASTEXITCODE)" }
} finally {
  Pop-Location
  Remove-Item $list
}

New-Item -ItemType Directory -Force $OutDir | Out-Null
Remove-Item -Force $vpk -ErrorAction SilentlyContinue
& $Source2Viewer -i "$gameAddon\" --vpk_create $vpk
if ($LASTEXITCODE -ne 0) { throw "Source2Viewer-CLI failed ($LASTEXITCODE)" }
Remove-Item -Recurse -Force $contentAddon, $gameAddon
"Built $vpk"
(Get-FileHash -Algorithm SHA256 $vpk).Hash
