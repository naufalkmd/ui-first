param(
  [switch]$Strict
)

$ErrorActionPreference = "Stop"

function Add-Issue {
  param(
    [System.Collections.Generic.List[string]]$Issues,
    [string]$Message
  )
  $Issues.Add($Message) | Out-Null
}

$repoRoot = Split-Path -Parent $PSScriptRoot
$packagePath = Join-Path $repoRoot "package.json"
if (-not (Test-Path -LiteralPath $packagePath)) {
  throw "package.json not found at repo root."
}

$pkg = Get-Content -Raw -LiteralPath $packagePath | ConvertFrom-Json
$issues = New-Object 'System.Collections.Generic.List[string]'

if (-not $pkg.name) { Add-Issue $issues "Missing package field: name" }
if (-not $pkg.displayName) { Add-Issue $issues "Missing package field: displayName" }
if (-not $pkg.description) { Add-Issue $issues "Missing package field: description" }
if (-not $pkg.version) { Add-Issue $issues "Missing package field: version" }
if (-not $pkg.publisher) { Add-Issue $issues "Missing package field: publisher" }
if (-not $pkg.main) { Add-Issue $issues "Missing package field: main" }
if (-not $pkg.license) { Add-Issue $issues "Missing package field: license" }
if (-not $pkg.engines.vscode) { Add-Issue $issues "Missing package field: engines.vscode" }

if (-not $pkg.icon) {
  Add-Issue $issues "Missing package field: icon (recommended for Marketplace listing)."
}
else {
  $iconPath = Join-Path $repoRoot $pkg.icon
  if (-not (Test-Path -LiteralPath $iconPath)) {
    Add-Issue $issues "Icon file not found at '$($pkg.icon)'."
  }
}

if (-not $pkg.repository -or -not $pkg.repository.url) {
  Add-Issue $issues "Missing package field: repository.url (required for clean publish without allow-missing-repository)."
}
if ($pkg.publisher -eq "local-dev") {
  Add-Issue $issues "Publisher is still 'local-dev'. Set a real Marketplace publisher id."
}
if ($pkg.private -eq $true) {
  Add-Issue $issues "package.json has private=true; remove it before public publish."
}

if (-not $pkg.keywords -or $pkg.keywords.Count -lt 3) {
  Add-Issue $issues "Add at least 3 keywords for better discoverability."
}

if (-not $pkg.categories -or $pkg.categories.Count -eq 0) {
  Add-Issue $issues "Add at least 1 Marketplace category."
}

$requiredFiles = @("README.md", "CHANGELOG.md", "LICENSE")
foreach ($required in $requiredFiles) {
  $requiredPath = Join-Path $repoRoot $required
  if (-not (Test-Path -LiteralPath $requiredPath)) {
    Add-Issue $issues "Required file missing: $required"
  }
}

if ($issues.Count -eq 0) {
  Write-Host "Marketplace preflight: PASS"
  exit 0
}

Write-Host "Marketplace preflight: ISSUES FOUND"
for ($i = 0; $i -lt $issues.Count; $i += 1) {
  Write-Host ("{0}. {1}" -f ($i + 1), $issues[$i])
}

if ($Strict) {
  throw "Strict preflight failed with $($issues.Count) issue(s)."
}

Write-Host "Non-strict mode: returning success so local build flow can continue."
exit 0
