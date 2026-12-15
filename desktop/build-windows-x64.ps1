[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string] $RuntimeArchive,
    [Parameter(Mandatory = $true)]
    [string] $OutputDirectory
)

$ErrorActionPreference = 'Stop'
$gameRoot = Split-Path -Parent $PSScriptRoot
$runtimePath = (Resolve-Path -LiteralPath $RuntimeArchive).Path
$expectedHash = '911cf1d9f6f0af55971f53a3e316b5c22706eaba6c54095f976446932c3cfd82'
if ((Get-FileHash -LiteralPath $runtimePath -Algorithm SHA256).Hash -ne $expectedHash) {
    throw 'Expected the official Electron v45.7.0 Windows x64 ZIP. The SHA-256 checksum does not match.'
}
if (Test-Path -LiteralPath $OutputDirectory) {
    throw "Output already exists. Choose a new directory: $OutputDirectory"
}

$output = New-Item -ItemType Directory -Path $OutputDirectory
Expand-Archive -LiteralPath $runtimePath -DestinationPath $output.FullName
Rename-Item -LiteralPath (Join-Path $output.FullName 'electron.exe') -NewName 'Patrol.exe'
$appRoot = Join-Path $output.FullName 'resources/app'
$bundledGame = Join-Path $appRoot 'game'
New-Item -ItemType Directory -Path $bundledGame | Out-Null
foreach ($file in @('main.cjs', 'package.json')) {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination $appRoot
}
foreach ($entry in @('index.html', 'src', 'vendor')) {
    Copy-Item -LiteralPath (Join-Path $gameRoot $entry) -Destination $bundledGame -Recurse
}
$bundledAssets = New-Item -ItemType Directory -Path (Join-Path $bundledGame 'assets')
Get-ChildItem -LiteralPath (Join-Path $gameRoot 'assets') -File |
    Copy-Item -Destination $bundledAssets.FullName
foreach ($directory in @('music', 'sfx')) {
    Copy-Item -LiteralPath (Join-Path $gameRoot "assets/$directory") -Destination $bundledAssets.FullName -Recurse
}
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'README-PLAY.txt') -Destination $output.FullName
Write-Output (Join-Path $output.FullName 'Patrol.exe')
