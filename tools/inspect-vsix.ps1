param(
  [string[]]$VsixPath = @(),
  [switch]$AsJson,
  [switch]$IncludeConfiguration
)

$ErrorActionPreference = "Stop"

Add-Type -AssemblyName "System.IO.Compression"
Add-Type -AssemblyName "System.IO.Compression.FileSystem"

function Resolve-VsixPath {
  param(
    [string]$RepoRoot,
    [string]$InputPath
  )

  if ([System.IO.Path]::IsPathRooted($InputPath)) {
    return (Resolve-Path -LiteralPath $InputPath).Path
  }

  return (Resolve-Path -LiteralPath (Join-Path $RepoRoot $InputPath)).Path
}

function Read-VsixManifest {
  param(
    [string]$ResolvedVsixPath
  )

  $archive = [System.IO.Compression.ZipFile]::OpenRead($ResolvedVsixPath)
  try {
    $manifestEntry = $archive.Entries |
      Where-Object { $_.FullName -ieq "extension/package.json" } |
      Select-Object -First 1

    if (-not $manifestEntry) {
      $manifestEntry = $archive.Entries |
        Where-Object { $_.FullName -imatch "package\.json$" } |
        Select-Object -First 1
    }

    if (-not $manifestEntry) {
      throw "No package.json found inside '$ResolvedVsixPath'."
    }

    $stream = $manifestEntry.Open()
    $reader = New-Object System.IO.StreamReader($stream)
    try {
      $jsonText = $reader.ReadToEnd()
    }
    finally {
      $reader.Dispose()
      $stream.Dispose()
    }
  }
  finally {
    $archive.Dispose()
  }

  return ($jsonText | ConvertFrom-Json)
}

function Get-ContributionRows {
  param(
    [object]$Contributes,
    [string]$PropertyName,
    [string[]]$Fields
  )

  $rows = @()
  if (-not $Contributes -or -not $Contributes.$PropertyName) {
    return $rows
  }

  foreach ($item in @($Contributes.$PropertyName)) {
    $row = [ordered]@{}
    foreach ($field in $Fields) {
      $row[$field] = [string]$item.$field
    }
    $rows += [pscustomobject]$row
  }

  return $rows
}

function Build-InspectionResult {
  param(
    [string]$ResolvedVsixPath,
    [object]$PackageJson
  )

  $contrib = $PackageJson.contributes
  $commands = Get-ContributionRows -Contributes $contrib -PropertyName "commands" -Fields @("command", "title", "category")

  $viewsContainers = @()
  if ($contrib -and $contrib.viewsContainers) {
    foreach ($slotName in $contrib.viewsContainers.PSObject.Properties.Name) {
      foreach ($slot in @($contrib.viewsContainers.$slotName)) {
        $viewsContainers += [pscustomobject]@{
          location = $slotName
          id       = [string]$slot.id
          title    = [string]$slot.title
          icon     = [string]$slot.icon
        }
      }
    }
  }

  $views = @()
  if ($contrib -and $contrib.views) {
    foreach ($containerId in $contrib.views.PSObject.Properties.Name) {
      foreach ($view in @($contrib.views.$containerId)) {
        $views += [pscustomobject]@{
          container = $containerId
          id        = [string]$view.id
          name      = [string]$view.name
          type      = [string]$view.type
        }
      }
    }
  }

  $menus = @()
  if ($contrib -and $contrib.menus) {
    foreach ($menuName in $contrib.menus.PSObject.Properties.Name) {
      foreach ($menuItem in @($contrib.menus.$menuName)) {
        $menus += [pscustomobject]@{
          menu    = $menuName
          command = [string]$menuItem.command
          when    = [string]$menuItem.when
          group   = [string]$menuItem.group
        }
      }
    }
  }

  $configuration = @()
  if ($contrib -and $contrib.configuration -and $contrib.configuration.properties) {
    foreach ($key in $contrib.configuration.properties.PSObject.Properties.Name) {
      $cfg = $contrib.configuration.properties.$key
      $defaultJson = if ($null -ne $cfg.default) {
        ($cfg.default | ConvertTo-Json -Compress)
      }
      else {
        ""
      }
      $configuration += [pscustomobject]@{
        key         = $key
        type        = [string]$cfg.type
        default     = $defaultJson
        description = [string]$cfg.description
      }
    }
  }

  return [pscustomobject]@{
    vsixPath         = $ResolvedVsixPath
    name             = [string]$PackageJson.name
    displayName      = [string]$PackageJson.displayName
    publisher        = [string]$PackageJson.publisher
    version          = [string]$PackageJson.version
    extensionId      = "$($PackageJson.publisher).$($PackageJson.name)"
    main             = [string]$PackageJson.main
    browser          = [string]$PackageJson.browser
    activationEvents = @($PackageJson.activationEvents)
    commands         = $commands
    viewsContainers  = $viewsContainers
    views            = $views
    menus            = $menus
    configuration    = $configuration
  }
}

function Write-Section {
  param(
    [string]$Title,
    [object[]]$Rows,
    [string[]]$Columns
  )

  Write-Output ""
  Write-Output "$Title ($($Rows.Count))"
  if ($Rows.Count -eq 0) {
    Write-Output "  <none>"
    return
  }

  ($Rows | Select-Object -Property $Columns | Format-Table -AutoSize | Out-String).TrimEnd() | Write-Output
}

$repoRoot = Split-Path -Parent $PSScriptRoot

if (-not $VsixPath -or $VsixPath.Count -eq 0) {
  $latestVsix = Get-ChildItem -Path $repoRoot -Filter "*.vsix" -File -ErrorAction SilentlyContinue |
    Sort-Object LastWriteTime -Descending |
    Select-Object -First 1

  if (-not $latestVsix) {
    throw "No VSIX files found in repo root. Pass one or more paths with -VsixPath."
  }

  $VsixPath = @($latestVsix.FullName)
}

$results = @()
foreach ($inputPath in $VsixPath) {
  $resolved = Resolve-VsixPath -RepoRoot $repoRoot -InputPath $inputPath
  $manifest = Read-VsixManifest -ResolvedVsixPath $resolved
  $results += Build-InspectionResult -ResolvedVsixPath $resolved -PackageJson $manifest
}

if ($AsJson) {
  if ($results.Count -eq 1) {
    $results[0] | ConvertTo-Json -Depth 12
  }
  else {
    $results | ConvertTo-Json -Depth 12
  }
  exit 0
}

foreach ($result in $results) {
  Write-Output ""
  Write-Output "VSIX: $($result.vsixPath)"
  Write-Output "Extension: $($result.extensionId)"
  Write-Output "Display Name: $($result.displayName)"
  Write-Output "Version: $($result.version)"
  Write-Output "Entry Points: main='$($result.main)' browser='$($result.browser)'"

  Write-Output ""
  Write-Output "Activation Events ($($result.activationEvents.Count))"
  if ($result.activationEvents.Count -eq 0) {
    Write-Output "  <none>"
  }
  else {
    foreach ($activationEvent in $result.activationEvents) {
      Write-Output "  - $activationEvent"
    }
  }

  Write-Section -Title "Commands" -Rows $result.commands -Columns @("command", "title", "category")
  Write-Section -Title "View Containers" -Rows $result.viewsContainers -Columns @("location", "id", "title", "icon")
  Write-Section -Title "Views" -Rows $result.views -Columns @("container", "id", "name", "type")
  Write-Section -Title "Menus" -Rows $result.menus -Columns @("menu", "command", "when", "group")

  if ($IncludeConfiguration) {
    Write-Section -Title "Configuration" -Rows $result.configuration -Columns @("key", "type", "default")
  }
}
