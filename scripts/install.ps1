[CmdletBinding()]
param([switch]$Install, [switch]$SkipBuild)

$ErrorActionPreference = 'Stop'
$pluginSource = Split-Path -Parent $PSScriptRoot
$marketplaceRoot = Join-Path $pluginSource 'dist/marketplace'
$codexCommand = (Get-Command codex -ErrorAction Stop).Source
$nodeCommand = (Get-Command node -ErrorAction Stop).Source
if ([int]((& $nodeCommand --version).TrimStart('v').Split('.')[0]) -lt 24) {
  throw 'Teammode UI requires Node.js 24 or newer.'
}

Push-Location -LiteralPath $pluginSource
try {
  if (-not $SkipBuild) {
    & npm.cmd ci --ignore-scripts --no-fund --no-audit
    if ($LASTEXITCODE -ne 0) { throw 'Dependency install failed.' }
    & npm.cmd run build
    if ($LASTEXITCODE -ne 0) { throw 'Plugin build failed.' }
    & npm.cmd test
    if ($LASTEXITCODE -ne 0) { throw 'Plugin checks failed; installation was not attempted.' }
  }
  foreach ($relativeFile in @('.agents/plugins/marketplace.json', 'plugins/teammode-ui/plugin.json', 'plugins/teammode-ui/mcp.json', 'plugins/teammode-ui/dist/server.mjs', 'plugins/teammode-ui/dist/teammode.html', 'plugins/teammode-ui/scripts/integrate-skill.mjs', 'plugins/teammode-ui/scripts/swarm.mjs', 'plugins/teammode-ui/resources/teammode-swarm/SKILL.md')) {
    if (-not (Test-Path -LiteralPath (Join-Path $marketplaceRoot $relativeFile) -PathType Leaf)) {
      throw "Missing built artifact: $relativeFile"
    }
  }
  Write-Output "Prepared local marketplace: $marketplaceRoot"
  Write-Output 'Plugin selector: teammode-ui@teammode-local'
  if (-not $Install) {
    Write-Output 'Preparation only. To install the reviewed package, run this script with -Install -SkipBuild.'
    return
  }
  # Official commands preserve unrelated marketplaces and configuration entries.
  & $codexCommand plugin marketplace add $marketplaceRoot --json
  if ($LASTEXITCODE -ne 0) { throw 'Could not register local marketplace.' }
  & $codexCommand plugin add 'teammode-ui@teammode-local' --json
  if ($LASTEXITCODE -ne 0) { throw 'Could not install plugin. The marketplace remains registered for inspection.' }
  Write-Output 'Plugin installation completed. After the first refresh or restart of Codex, enabling Teammode asks the coordinator to open its native panel automatically.'
  Write-Output 'Installation does not prove the native panel rendered; verify it in the desktop host.'
} finally {
  Pop-Location
}
