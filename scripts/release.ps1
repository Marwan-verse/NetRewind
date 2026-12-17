param([string]$Wix = "wix")
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
function Confirm-BuildStep([string]$label) {
    if ($LASTEXITCODE -ne 0) { throw "$label failed with code $LASTEXITCODE" }
}
npm.cmd run build
Confirm-BuildStep "Building dashboard"
dotnet publish desktop/NetRewind.csproj -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:EnableCompressionInSingleFile=true -p:DebugType=none -p:DebugSymbols=false -o dist/portable
Confirm-BuildStep "Publishing Windows app"
node scripts/pack.mjs
Confirm-BuildStep "Packaging ZIP"
& $Wix build installer/NetRewind.wxs -arch x64 -o dist/NetRewind-Setup-x64.msi
Confirm-BuildStep "Building installer"
$files = @('NetRewind-Setup-x64.msi','NetRewind-Windows-x64.zip','NetRewind-Demo.html')
$hashes = foreach ($name in $files) {
    $value = Get-FileHash -LiteralPath (Join-Path 'dist' $name) -Algorithm SHA256
    "$($value.Hash.ToLowerInvariant())  $name"
}
Set-Content -LiteralPath dist/SHA256SUMS.txt -Value $hashes -Encoding Ascii
$hashes
