$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$manifest = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'module.json') | ConvertFrom-Json
$files = @('module.json','README.md','LICENSE','npc-template.json','batch-template.json',
           'main.js','core.js','batch-app.js','batch.js','import.js','notes.js','upload.css','upload.hbs','batch.hbs')
$dist = Join-Path $PSScriptRoot 'dist'
New-Item -ItemType Directory -Path $dist -Force | Out-Null
$path = Join-Path $dist "$($manifest.id)-v$($manifest.version).zip"
if (-not $manifest.download.EndsWith("/$(Split-Path -Leaf $path)")) { throw 'Manifest and ZIP name disagree' }
$stream = [IO.File]::Open($path, [IO.FileMode]::Create)
try {
  $zip = [IO.Compression.ZipArchive]::new($stream, [IO.Compression.ZipArchiveMode]::Create)
  try {
    foreach ($name in $files) {
      $content = [IO.File]::ReadAllText((Join-Path $PSScriptRoot $name)).Replace("`r`n","`n")
      $bytes = [Text.Encoding]::UTF8.GetBytes($content)
      $entry = $zip.CreateEntry("$($manifest.id)/$name")
      $entry.LastWriteTime = [DateTimeOffset]::new(2026,12,13,0,0,0,[TimeSpan]::Zero)
      $target = $entry.Open()
      try { $target.Write($bytes,0,$bytes.Length) } finally { $target.Dispose() }
    }
  } finally { $zip.Dispose() }
} finally { $stream.Dispose() }
Get-FileHash -LiteralPath $path -Algorithm SHA256
