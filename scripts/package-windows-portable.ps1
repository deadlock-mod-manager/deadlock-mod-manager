[CmdletBinding()]
param(
    [Parameter(Mandatory)][string] $ReleaseDir,
    [Parameter(Mandatory)][string] $Version,
    [string] $OutputDir = './artifact-output'
)

$ErrorActionPreference = 'Stop'
$installers = @(Get-ChildItem -LiteralPath (Join-Path $ReleaseDir 'bundle/nsis') -Filter '*-setup.exe')
if ($installers.Count -ne 1 -or $installers[0].Name -ne "Deadlock Mod Manager_${Version}_x64-setup.exe") {
    throw "Expected one x64 NSIS installer for $Version"
}

# Extract the exact runtime Tauri ships. New Chromium releases change the DLL list.
$payload = Join-Path $ReleaseDir 'portable'
New-Item -ItemType Directory -Path $payload | Out-Null
7z x $installers[0].FullName "-o$payload" '-x!$PLUGINSDIR' '-x!uninstall.exe'
if ($LASTEXITCODE) { throw 'Cannot extract the NSIS payload' }
foreach ($file in 'libcef.dll', 'resources.pak', 'icudtl.dat', 'locales/en-US.pak') {
    if ((Get-Item -LiteralPath (Join-Path $payload $file)).Length -eq 0) {
        throw "Empty Chromium file $file"
    }
}

$app = 'deadlock-mod-manager.exe'
if ((Get-FileHash -LiteralPath (Join-Path $payload $app)).Hash -ne (Get-FileHash -LiteralPath (Join-Path $ReleaseDir $app)).Hash) {
    throw 'Installer changed the signed application executable'
}

New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null
$archive = Join-Path $OutputDir "Deadlock Mod Manager_${Version}_x64-portable.zip"
Compress-Archive -Path (Join-Path $payload '*') -DestinationPath $archive
7z t $archive
if ($LASTEXITCODE) { throw 'Portable archive failed integrity check' }
