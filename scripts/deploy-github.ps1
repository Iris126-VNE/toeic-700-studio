[CmdletBinding()]
param(
    [string]$BuildDir = (Join-Path $env:LOCALAPPDATA "toeic-700-studio-build"),
    [string]$RepoUrl = "https://github.com/Iris126-VNE/toeic-700-studio.git",
    [string]$LiveUrl = "https://iris126-vne.github.io/toeic-700-studio/",
    [switch]$SkipDriveSync
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$InvokedRoot = [System.IO.Path]::GetFullPath((Join-Path $ScriptDir ".."))
$BuildDir = [System.IO.Path]::GetFullPath($BuildDir)

if (-not (Test-Path -LiteralPath $BuildDir)) {
    throw "Build workspace not found: $BuildDir"
}

$ExcludeDirs = @("node_modules", ".venv", ".git", ".superpowers", "data")
$ExcludeFiles = @("*.local", ".DS_Store", "Thumbs.db")

function Invoke-RobocopyChecked {
    param([string[]]$Arguments)
    & robocopy @Arguments | Out-Null
    $code = $LASTEXITCODE
    if ($code -ge 8) {
        throw "robocopy failed with exit code $code. Args: $($Arguments -join ' ')"
    }
}

function Invoke-Step {
    param(
        [string]$Label,
        [scriptblock]$Action
    )
    Write-Host ""
    Write-Host "==> $Label" -ForegroundColor Cyan
    & $Action
}

# Step 1: If invoked from Google Drive (or another mirror), sync edited sources into NTFS build dir.
$NormalizedInvoked = $InvokedRoot.TrimEnd('\')
$NormalizedBuild = $BuildDir.TrimEnd('\')
if ($NormalizedInvoked -ine $NormalizedBuild) {
    Invoke-Step "Syncing edited source files from $InvokedRoot -> $BuildDir" {
        foreach ($dir in @("src", "scripts")) {
            $srcPath = Join-Path $InvokedRoot $dir
            if (Test-Path -LiteralPath $srcPath) {
                $dstPath = Join-Path $BuildDir $dir
                New-Item -ItemType Directory -Path $dstPath -Force | Out-Null
                $argsList = @(
                    $srcPath,
                    $dstPath,
                    "/MIR",
                    "/XD"
                ) + $ExcludeDirs + @("/XF") + $ExcludeFiles + @(
                    "/R:2", "/W:1", "/NFL", "/NDL", "/NJH", "/NJS", "/NP"
                )
                Invoke-RobocopyChecked -Arguments $argsList
                Write-Host "  Synced directory: $dir"
            }
        }

        $rootFilesToSync = @(
            "index.html",
            "server.mjs",
            "start-toeic700.bat",
            "update-web.bat"
        )
        $existingFiles = @()
        foreach ($file in $rootFilesToSync) {
            if (Test-Path -LiteralPath (Join-Path $InvokedRoot $file)) {
                $existingFiles += $file
            }
        }
        if ($existingFiles.Count -gt 0) {
            $rootArgs = @($InvokedRoot, $BuildDir) + $existingFiles + @(
                "/R:2", "/W:1", "/NFL", "/NDL", "/NJH", "/NJS", "/NP"
            )
            Invoke-RobocopyChecked -Arguments $rootArgs
            Write-Host "  Synced root files: $($existingFiles -join ', ')"
        }
    }
}

Push-Location $BuildDir
try {
    # Step 2: Full verification & production build inside NTFS workspace.
    Invoke-Step "Type-checking (tsc --noEmit)" {
        & npx.cmd tsc --noEmit
        if ($LASTEXITCODE -ne 0) { throw "TypeScript check failed (exit $LASTEXITCODE)." }
    }

    Invoke-Step "Running unit tests (vitest run)" {
        & npx.cmd vitest run
        if ($LASTEXITCODE -ne 0) { throw "Vitest failed (exit $LASTEXITCODE)." }
    }

    Invoke-Step "Verifying audio & image assets" {
        & node scripts/verify_assets.mjs --with-images
        if ($LASTEXITCODE -ne 0) { throw "Asset verification failed (exit $LASTEXITCODE)." }
    }

    Invoke-Step "Building production bundle (npm.cmd run build)" {
        & npm.cmd run build
        if ($LASTEXITCODE -ne 0) { throw "Production build failed (exit $LASTEXITCODE)." }
        if (-not (Test-Path -LiteralPath (Join-Path $BuildDir "dist\index.html"))) {
            throw "Build completed without dist\index.html."
        }
    }

    # Step 3: Publish updated build back to Google Drive so local launcher stays in sync.
    if (-not $SkipDriveSync) {
        $PublishScript = Join-Path $BuildDir "scripts\publish-to-drive.ps1"
        if (Test-Path -LiteralPath $PublishScript) {
            Invoke-Step "Syncing build to Google Drive" {
                & powershell -NoProfile -ExecutionPolicy Bypass -File $PublishScript
                if ($LASTEXITCODE -ne 0) { throw "publish-to-drive.ps1 failed (exit $LASTEXITCODE)." }
            }
        }
    }

    # Step 4: Ensure origin remote, commit safe source changes, and push main.
    Invoke-Step "Updating GitHub repository (main)" {
        $existingRemote = $null
        $prevEAP = $ErrorActionPreference
        $ErrorActionPreference = "Continue"
        try {
            $remoteOut = & git remote get-url origin 2>$null
            if ($LASTEXITCODE -eq 0) {
                $existingRemote = ($remoteOut | Out-String).Trim()
            }
        } finally {
            $ErrorActionPreference = $prevEAP
        }

        if (-not $existingRemote) {
            & git remote add origin $RepoUrl
            if ($LASTEXITCODE -ne 0) { throw "Failed to add origin remote." }
        } elseif ($existingRemote -ne $RepoUrl) {
            & git remote set-url origin $RepoUrl
            if ($LASTEXITCODE -ne 0) { throw "Failed to update origin remote." }
        }

        $safePaths = @(
            "src",
            "tests",
            "public",
            "scripts",
            "index.html",
            "package.json",
            "package-lock.json",
            "tsconfig.json",
            "vite.config.ts",
            "vitest.config.ts",
            "server.mjs",
            "start-toeic700.bat",
            "update-web.bat",
            ".gitignore"
        )
        $presentPaths = @()
        foreach ($p in $safePaths) {
            if (Test-Path -LiteralPath (Join-Path $BuildDir $p)) {
                $presentPaths += $p
            }
        }

        if ($presentPaths.Count -gt 0) {
            & git add -- @presentPaths
            if ($LASTEXITCODE -ne 0) { throw "git add failed." }
        }

        & git diff --cached --quiet
        if ($LASTEXITCODE -ne 0) {
            $stagedFiles = & git diff --cached --name-only
            foreach ($sf in $stagedFiles) {
                if ($sf -match '^data/|(^|/)(node_modules|\.venv|\.superpowers|dist)/' -or $sf -match '(\.local$|\.env$|\.pem$|\.key$)') {
                    throw "Refusing to commit forbidden path: $sf"
                }
            }
            $stamp = Get-Date -Format "yyyy-MM-dd HH:mm"
            & git commit -m "chore: update TOEIC 700 Studio ($stamp)"
            if ($LASTEXITCODE -ne 0) { throw "git commit failed." }
        } else {
            Write-Host "  No new source changes to commit."
        }

        & git push origin HEAD:main
        if ($LASTEXITCODE -ne 0) { throw "git push origin HEAD:main failed." }
    }

    # Capture git identity so the temporary orphan gh-pages commit always has author metadata.
    $gitName = ""
    $gitEmail = ""
    $prevEAP = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        $nOut = & git config user.name 2>$null
        if ($LASTEXITCODE -eq 0) { $gitName = ($nOut | Out-String).Trim() }
        $eOut = & git config user.email 2>$null
        if ($LASTEXITCODE -eq 0) { $gitEmail = ($eOut | Out-String).Trim() }
    } finally {
        $ErrorActionPreference = $prevEAP
    }
    if (-not $gitName) { $gitName = "TOEIC 700 Studio Deploy" }
    if (-not $gitEmail) { $gitEmail = "noreply@users.noreply.github.com" }

    # Step 5: Deploy dist/ + .nojekyll onto clean orphan gh-pages branch in a temp NTFS directory.
    $TempPagesDir = Join-Path ([System.IO.Path]::GetTempPath()) ("toeic-gh-pages-" + [System.Guid]::NewGuid().ToString("N"))
    Invoke-Step "Publishing dist/ to gh-pages branch" {
        New-Item -ItemType Directory -Path $TempPagesDir -Force | Out-Null
        try {
            $distDir = Join-Path $BuildDir "dist"
            Invoke-RobocopyChecked -Arguments @(
                $distDir,
                $TempPagesDir,
                "/MIR",
                "/R:2", "/W:1", "/NFL", "/NDL", "/NJH", "/NJS", "/NP"
            )

            $noJekyllPath = Join-Path $TempPagesDir ".nojekyll"
            New-Item -ItemType File -Path $noJekyllPath -Force | Out-Null

            Push-Location $TempPagesDir
            try {
                & git init -b gh-pages
                if ($LASTEXITCODE -ne 0) {
                    & git init
                    if ($LASTEXITCODE -ne 0) { throw "git init failed in temp dir." }
                    & git checkout -b gh-pages
                    if ($LASTEXITCODE -ne 0) { throw "git checkout -b gh-pages failed." }
                }

                & git config user.name $gitName
                & git config user.email $gitEmail
                & git add -A
                if ($LASTEXITCODE -ne 0) { throw "git add failed in gh-pages temp dir." }

                $stamp = Get-Date -Format "yyyy-MM-dd HH:mm"
                & git commit -m "deploy: GitHub Pages ($stamp)"
                if ($LASTEXITCODE -ne 0) { throw "git commit failed in gh-pages temp dir." }

                & git remote add origin $RepoUrl
                if ($LASTEXITCODE -ne 0) { throw "git remote add origin failed in gh-pages temp dir." }

                & git push --force origin gh-pages
                if ($LASTEXITCODE -ne 0) { throw "git push --force origin gh-pages failed." }
            } finally {
                Pop-Location
            }
        } finally {
            if (Test-Path -LiteralPath $TempPagesDir) {
                Remove-Item -LiteralPath $TempPagesDir -Recurse -Force -ErrorAction SilentlyContinue
            }
        }
    }

    Write-Host ""
    Write-Host "============================================================" -ForegroundColor Green
    Write-Host "  DEPLOYED SUCCESSFULLY TO GITHUB PAGES!" -ForegroundColor Green
    Write-Host "  Live URL: $LiveUrl" -ForegroundColor Green
    Write-Host "  (GitHub Pages updates within ~1-2 minutes.)" -ForegroundColor DarkGreen
    Write-Host "============================================================" -ForegroundColor Green
    Write-Host ""
} finally {
    Pop-Location
}
