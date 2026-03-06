param(
  [string]$VsixPath = ".\\ui-first-0.1.0.vsix",
  [string]$ExtensionId = "",
  [switch]$KeepProfile
)

$ErrorActionPreference = "Stop"

function Get-CodeCli {
  $codeCmd = Get-Command "code.cmd" -ErrorAction SilentlyContinue
  if ($codeCmd) {
    return $codeCmd.Source
  }

  $code = Get-Command "code" -ErrorAction SilentlyContinue
  if ($code) {
    return $code.Source
  }

  throw "VS Code CLI not found. Ensure 'code' is available in PATH."
}

function Invoke-CodeCli {
  param(
    [string]$CodeCli,
    [string[]]$Arguments
  )

  & $CodeCli @Arguments
  if ($LASTEXITCODE -ne 0) {
    throw "VS Code CLI failed with exit code $LASTEXITCODE for args: $($Arguments -join ' ')"
  }
}

$repoRoot = Split-Path -Parent $PSScriptRoot
$codeCli = Get-CodeCli

$packagePath = Join-Path $repoRoot "package.json"
if (-not (Test-Path -LiteralPath $packagePath)) {
  throw "package.json not found in repo root."
}

$pkg = Get-Content -Raw -LiteralPath $packagePath | ConvertFrom-Json
if (-not $ExtensionId) {
  if (-not $pkg.publisher -or -not $pkg.name) {
    throw "Cannot infer extension id from package.json (publisher/name missing)."
  }
  $ExtensionId = "$($pkg.publisher).$($pkg.name)"
}

$resolvedVsix = Resolve-Path -LiteralPath (Join-Path $repoRoot $VsixPath) -ErrorAction SilentlyContinue
if (-not $resolvedVsix) {
  $latestVsix = Get-ChildItem -Path $repoRoot -Filter "$($pkg.name)-*.vsix" -File -ErrorAction SilentlyContinue |
    Sort-Object LastWriteTime -Descending |
    Select-Object -First 1
  if ($latestVsix) {
    $resolvedVsix = $latestVsix.FullName
  }
}

if (-not $resolvedVsix) {
  throw "VSIX not found at '$VsixPath'. Run 'npm run package:vsix' first."
}

$smokeRoot = Join-Path $repoRoot ".smoke-vscode"
$userDir = Join-Path $smokeRoot "user"
$extensionsDir = Join-Path $smokeRoot "extensions"

New-Item -ItemType Directory -Force -Path $userDir, $extensionsDir | Out-Null

Write-Host "Installing VSIX in isolated profile..."
$resolvedVsixPath = if ($resolvedVsix -is [string]) { $resolvedVsix } else { $resolvedVsix.Path }
Invoke-CodeCli -CodeCli $codeCli -Arguments @(
  "--extensions-dir", $extensionsDir,
  "--user-data-dir", $userDir,
  "--install-extension", $resolvedVsixPath,
  "--force"
)

$installed = & $codeCli --extensions-dir $extensionsDir --user-data-dir $userDir --list-extensions --show-versions
if ($LASTEXITCODE -ne 0) {
  throw "Failed to list extensions after installation."
}
if ($installed -notmatch [regex]::Escape($ExtensionId)) {
  throw "Smoke install failed: '$ExtensionId' not found in isolated extension list."
}

Write-Host "Installed extension entry:"
$installed | Where-Object { $_ -match [regex]::Escape($ExtensionId) } | Out-Host

Write-Host "Uninstalling extension from isolated profile..."
Invoke-CodeCli -CodeCli $codeCli -Arguments @(
  "--extensions-dir", $extensionsDir,
  "--user-data-dir", $userDir,
  "--uninstall-extension", $ExtensionId
)

$afterUninstall = & $codeCli --extensions-dir $extensionsDir --user-data-dir $userDir --list-extensions --show-versions
if ($LASTEXITCODE -ne 0) {
  throw "Failed to list extensions after uninstall."
}
if ($afterUninstall -match [regex]::Escape($ExtensionId)) {
  throw "Smoke uninstall failed: '$ExtensionId' still listed."
}

Write-Host "Smoke test passed: install + uninstall succeeded."

if (-not $KeepProfile -and (Test-Path -LiteralPath $smokeRoot)) {
  try {
    for ($attempt = 1; $attempt -le 5; $attempt += 1) {
      try {
        Remove-Item -LiteralPath $smokeRoot -Recurse -Force
        Write-Host "Removed temporary smoke profile directory."
        break
      }
      catch {
        if ($attempt -eq 5) {
          throw
        }
        Start-Sleep -Milliseconds 400
      }
    }
  }
  catch {
    Write-Warning "Could not remove smoke profile directory: $($_.Exception.Message)"
  }
}
