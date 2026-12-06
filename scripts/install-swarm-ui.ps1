param([switch]$Install, [switch]$SkipBuild)
$ErrorActionPreference='Stop'
$isPackaged=Test-Path -LiteralPath (Join-Path $PSScriptRoot '.agents/plugins/marketplace.json')
$sourceRoot=Split-Path -Parent $PSScriptRoot
$marketplaceRoot=if($isPackaged){$PSScriptRoot}else{Join-Path $sourceRoot 'dist/swarm-marketplace'}
$nodeCommand=(Get-Command node -ErrorAction Stop).Source
if([int]((& $nodeCommand --version).TrimStart('v').Split('.')[0]) -lt 24){throw 'Disco Cooperation requires Node.js 24 or newer.'}
if(-not $isPackaged -and -not $SkipBuild){
 Push-Location -LiteralPath $sourceRoot
 try{
  & npm.cmd ci --ignore-scripts --no-fund --no-audit
  if($LASTEXITCODE -ne 0){throw 'Dependency install failed'}
  & npm.cmd run build:swarm-ui
  if($LASTEXITCODE -ne 0){throw 'Independent build failed'}
  & $nodeCommand --test tests/codex-swarm-ui-package.test.mjs
  if($LASTEXITCODE -ne 0){throw 'Isolated package checks failed'}
 }finally{Pop-Location}
}
$pluginRoot=Join-Path $marketplaceRoot 'plugins/codex-swarm-ui'
foreach($file in @('plugin.json','mcp.json','dist/server.mjs','dist/codex-swarm.html','resources/codex-swarm/SKILL.md')){
 if(-not(Test-Path -LiteralPath (Join-Path $pluginRoot $file) -PathType Leaf)){throw "Missing standalone artifact: $file"}
}
Write-Output "Prepared independent marketplace: $marketplaceRoot"
if(-not $Install){Write-Output 'Run with -Install -SkipBuild to install this package.';return}
$codexCommand=(Get-Command codex -ErrorAction Stop).Source
& $codexCommand plugin marketplace add $marketplaceRoot --json
if($LASTEXITCODE -ne 0){throw 'Could not register Disco Cooperation marketplace'}
& $codexCommand plugin add 'codex-swarm-ui@codex-swarm-local' --json
if($LASTEXITCODE -ne 0){throw 'Could not install Disco Cooperation UI'}
$codexRoot=if($env:CODEX_HOME){$env:CODEX_HOME}else{Join-Path ([Environment]::GetFolderPath('UserProfile')) '.codex'}
$skillTarget=Join-Path $codexRoot 'skills/codex-swarm'
if(Test-Path -LiteralPath $skillTarget){
 $backup=Join-Path $codexRoot ('backups/codex-swarm-ui/'+[DateTime]::UtcNow.ToString('yyyyMMdd-HHmmss-ffff'))
 New-Item -ItemType Directory -Path $backup -Force | Out-Null
 Copy-Item -LiteralPath $skillTarget -Destination (Join-Path $backup 'codex-swarm') -Recurse
 Write-Output "Existing skill backed up: $backup"
}
New-Item -ItemType Directory -Path $skillTarget -Force | Out-Null
Get-ChildItem -LiteralPath (Join-Path $pluginRoot 'resources/codex-swarm') | Copy-Item -Destination $skillTarget -Recurse -Force
Write-Output 'Disco Cooperation skill and UI installed. If the new tools are not visible in the current host session, refresh plugins or reopen the chat.'
Write-Output 'Installation alone does not prove native rendering or navigation; verify those in the desktop host.'
