# Publish ManaLoop to GitHub Pages (first publish and later updates).
# (ASCII only on purpose: Windows PowerShell 5.1 mis-reads UTF-8 without BOM.)
#
#   Usage : open PowerShell in this folder, then   .\publish.ps1
#           custom repo name:                       .\publish.ps1 -Repo my-manaloop
#
# Needs: git and GitHub CLI (gh), and `gh auth login` already done.
# WARNING: this uploads this folder to GitHub as a PUBLIC repository (free Pages needs public).
#          API keys are stored only in each device's browser, so they are NOT in the repo.

param(
  [string]$Repo = 'manaloop',
  [switch]$Private   # only if your plan supports Pages on private repos
)

$ErrorActionPreference = 'Continue'   # native commands (git/gh) write warnings to stderr; check $LASTEXITCODE instead
Set-Location $PSScriptRoot

if (-not (Get-Command git -ErrorAction SilentlyContinue)) { throw 'git not found' }
if (-not (Get-Command gh -ErrorAction SilentlyContinue)) { throw 'gh (GitHub CLI) not found: https://cli.github.com/' }
gh auth status | Out-Null

if (-not (Test-Path .git)) { git init -b main | Out-Null }
git add -A
git diff --cached --quiet
if ($LASTEXITCODE -ne 0) { git commit -m 'ManaLoop: update' | Out-Null }

$user = (gh api user --jq .login).Trim()
$full = "$user/$Repo"

gh repo view $full 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) {
  $vis = if ($Private) { '--private' } else { '--public' }
  Write-Host "Creating repository $full ($vis)"
  gh repo create $full $vis --source . --remote origin --push
  if ($LASTEXITCODE -ne 0) { throw 'gh repo create failed' }
} else {
  if (-not (git remote | Select-String -SimpleMatch 'origin')) { git remote add origin "https://github.com/$full.git" }
  git push -u origin main
  if ($LASTEXITCODE -ne 0) { throw 'git push failed' }
}

# Pages source = branch main, folder / (needs no workflow scope on the gh token)
gh api -X POST "repos/$full/pages" -f "source[branch]=main" -f "source[path]=/" 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) { gh api -X PUT "repos/$full/pages" -f "source[branch]=main" -f "source[path]=/" 2>$null | Out-Null }

Write-Host ''
Write-Host 'Deploy started. It is usually live in 1-2 minutes at:' -ForegroundColor Green
Write-Host "  https://$user.github.io/$Repo/"
Write-Host "Progress: gh run watch   or   https://github.com/$full/actions"


