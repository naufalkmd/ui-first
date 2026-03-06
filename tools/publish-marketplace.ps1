param(
  [switch]$PreRelease,
  [switch]$DryRun,
  [string]$Pat = ""
)

$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $repoRoot

Write-Host "Running strict marketplace preflight..."
& pwsh -NoProfile -ExecutionPolicy Bypass -File (Join-Path $repoRoot "tools/marketplace-preflight.ps1") -Strict

if ($DryRun) {
  if ($PreRelease) {
    Write-Host "Dry run selected. Would execute: npx @vscode/vsce publish --pre-release -p <VSCE_PAT>"
  }
  else {
    Write-Host "Dry run selected. Would execute: npx @vscode/vsce publish -p <VSCE_PAT>"
  }
  exit 0
}

$token = $Pat
if (-not $token) {
  $token = $env:VSCE_PAT
}

if (-not $token) {
  throw "VSCE PAT missing. Provide -Pat or set VSCE_PAT environment variable."
}

if ($PreRelease) {
  Write-Host "Publishing pre-release to VS Code Marketplace..."
  & npx @vscode/vsce publish --pre-release -p $token
}
else {
  Write-Host "Publishing stable release to VS Code Marketplace..."
  & npx @vscode/vsce publish -p $token
}

if ($LASTEXITCODE -ne 0) {
  throw "vsce publish failed with exit code $LASTEXITCODE"
}

Write-Host "Marketplace publish completed."

