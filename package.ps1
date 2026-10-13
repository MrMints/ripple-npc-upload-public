$ErrorActionPreference = 'Stop'
$moduleRoot = $PSScriptRoot
$workspaceRoot = Split-Path -Parent $moduleRoot
$distRoot = Join-Path $workspaceRoot 'dist'
New-Item -ItemType Directory -Path $distRoot -Force | Out-Null
$archivePath = Join-Path $distRoot 'ripple-npc-upload-v0.1.0.zip'
$stageRoot = Join-Path $distRoot 'ripple-npc-upload-package'
$stageModule = Join-Path $stageRoot 'ripple-npc-upload'
New-Item -ItemType Directory -Path $stageModule -Force | Out-Null
foreach ($name in @('module.json','README.md','LICENSE','npc-template.json','main.js','core.js','upload.css','upload.hbs')) {
  Copy-Item -LiteralPath (Join-Path $moduleRoot $name) -Destination $stageModule -Recurse -Force
}
Compress-Archive -LiteralPath $stageModule -DestinationPath $archivePath -Force
Write-Output $archivePath
