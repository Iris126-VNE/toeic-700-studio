[CmdletBinding()]
param(
    [string]$SourceDir = "C:\Users\Admin\AppData\Local\toeic-700-studio-build",
    [string]$TargetDir = "h:\My Drive\1.Work\0. IRIS sever\Gi$([char]0x1EA3)i tr$([char]0x00ED)\toeic-700-app"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$SourceDir = [System.IO.Path]::GetFullPath($SourceDir)
$TargetDir = [System.IO.Path]::GetFullPath($TargetDir)

if (-not (Test-Path -LiteralPath $SourceDir)) {
    throw "Source directory does not exist: $SourceDir"
}

$DistDir = Join-Path $SourceDir "dist"
if (-not (Test-Path -LiteralPath $DistDir)) {
    throw "Missing build output '$DistDir'. Run 'npm.cmd run build' first."
}

New-Item -ItemType Directory -Path $TargetDir -Force | Out-Null

$ExcludeDirs = @("node_modules", ".venv", ".git", ".superpowers")
$ExcludeFiles = @("*.local", ".DS_Store", "Thumbs.db")

function Invoke-RobocopyChecked {
    param([string[]]$Arguments)
    & robocopy @Arguments | Out-Null
    $code = $LASTEXITCODE
    if ($code -ge 8) {
        throw "robocopy failed with exit code $code. Args: $($Arguments -join ' ')"
    }
}

$CopyDirs = @("src", "dist", "scripts")
foreach ($dir in $CopyDirs) {
    $srcPath = Join-Path $SourceDir $dir
    if (-not (Test-Path -LiteralPath $srcPath)) {
        throw "Required directory missing: $srcPath"
    }
    $dstPath = Join-Path $TargetDir $dir
    New-Item -ItemType Directory -Path $dstPath -Force | Out-Null
    $argsList = @(
        $srcPath,
        $dstPath,
        "/MIR",
        "/XD"
    ) + $ExcludeDirs + @("/XF") + $ExcludeFiles + @(
        "/R:2",
        "/W:1",
        "/NFL",
        "/NDL",
        "/NJH",
        "/NJS",
        "/NP"
    )
    Invoke-RobocopyChecked -Arguments $argsList
    Write-Host "Synced directory: $dir"
}

$RootFiles = @(
    "server.mjs",
    "start-toeic700.bat",
    "update-web.bat",
    "package.json",
    "tsconfig.json",
    "vite.config.ts",
    "vitest.config.ts",
    "index.html"
)

foreach ($file in $RootFiles) {
    $filePath = Join-Path $SourceDir $file
    if (-not (Test-Path -LiteralPath $filePath)) {
        throw "Required file missing: $filePath"
    }
}

$rootArgs = @(
    $SourceDir,
    $TargetDir
) + $RootFiles + @(
    "/R:2",
    "/W:1",
    "/NFL",
    "/NDL",
    "/NJH",
    "/NJS",
    "/NP"
)
Invoke-RobocopyChecked -Arguments $rootArgs
Write-Host "Synced root files: $($RootFiles -join ', ')"

# Safety check: ensure forbidden folders are absent from target
foreach ($forbidden in @("node_modules", ".venv")) {
    $forbiddenPath = Join-Path $TargetDir $forbidden
    if (Test-Path -LiteralPath $forbiddenPath) {
        throw "Forbidden directory detected in target: $forbiddenPath"
    }
}

Write-Host "Publish completed successfully -> $TargetDir"
