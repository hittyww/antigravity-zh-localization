param(
  [switch]$Uninstall
)

$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$TargetDir = Join-Path $HOME '.gemini\config\plugins\zh-localization'

if ($Uninstall) {
  if (Test-Path -LiteralPath $TargetDir) {
    Remove-Item -LiteralPath $TargetDir -Recurse -Force
    Write-Host "[zh-localization] Uninstalled from: $TargetDir" -ForegroundColor Yellow
  } else {
    Write-Host "[zh-localization] Not installed at: $TargetDir" -ForegroundColor Gray
  }
  exit 0
}

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
  Write-Warning "Node.js (>= 20) was not found in PATH. Skill reference rules still work, but bundled .mjs verification scripts require Node.js."
} else {
  $nodeVer = & node --version
  Write-Host "[zh-localization] Detected Node.js $nodeVer" -ForegroundColor Cyan
}

New-Item -ItemType Directory -Path $TargetDir -Force | Out-Null

# Clean old runtime directories so stale files never linger across upgrades
foreach ($sub in @('skills', 'assets')) {
  $destSub = Join-Path $TargetDir $sub
  if (Test-Path -LiteralPath $destSub) {
    Remove-Item -LiteralPath $destSub -Recurse -Force
  }
}

foreach ($file in @('plugin.json', 'README.md', 'LICENSE')) {
  $srcFile = Join-Path $RepoRoot $file
  if (Test-Path -LiteralPath $srcFile) {
    Copy-Item -LiteralPath $srcFile -Destination (Join-Path $TargetDir $file) -Force
  }
}

foreach ($sub in @('assets', 'skills')) {
  $srcSub = Join-Path $RepoRoot $sub
  if (Test-Path -LiteralPath $srcSub) {
    Copy-Item -LiteralPath $srcSub -Destination (Join-Path $TargetDir $sub) -Recurse -Force
  }
}

Write-Host "[zh-localization] Installed v2.0.0 to: $TargetDir" -ForegroundColor Green
Write-Host "Available in Antigravity Customizations -> Plugins (takes effect on next turn)."
