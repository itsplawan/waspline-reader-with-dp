param(
  [switch]$NoZip
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$ext = Join-Path $root 'extension'
$dist = Join-Path $root 'dist'

if (-not (Test-Path $ext)) {
  throw "Extension folder not found: $ext"
}

$manifest = Get-Content (Join-Path $ext 'manifest.json') -Raw | ConvertFrom-Json
$version = $manifest.version
$zip = Join-Path $dist "decreased-productivity-waspline-$version.zip"

if ($NoZip) {
  Write-Host "Extension source: $ext"
  exit 0
}

New-Item -ItemType Directory -Force -Path $dist | Out-Null
if (Test-Path $zip) { Remove-Item $zip -Force }

Compress-Archive -Path (Join-Path $ext '*') -DestinationPath $zip -Force
Write-Host "Built $zip"
