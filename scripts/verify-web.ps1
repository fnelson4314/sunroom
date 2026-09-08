# Did the web deploy actually reach the live site?
#
# "Ready" in the Vercel dashboard does NOT mean the site changed. An Instant
# Rollback PINS the production domain to the deployment you rolled back to, and
# later production deploys do not reclaim it -- so `Deploy: WEB` can upload the
# right bundle, be accepted, report Ready, and leave reps on old code. That
# happened on 2026-09-07 and a hard refresh cannot tell you, because the server
# is genuinely sending the old JavaScript.
#
# Expo writes the bundle's content hash into its filename, so comparing the
# filename the local build references against the one the live site references
# answers it exactly. Same hash = landed. Different = did not, whatever the
# dashboard says. Fix with:
#   vercel promote <the deployment url>

$ErrorActionPreference = "Stop"
$site = "https://sunroom-henna.vercel.app/"
$repo = Split-Path -Parent $PSScriptRoot
$indexPath = Join-Path $repo "sunroom-app/dist-web/index.html"
$pattern = "entry-[a-f0-9]+[.]js"

if (-not (Test-Path $indexPath)) {
  Write-Host "No local build at sunroom-app/dist-web/index.html." -ForegroundColor Yellow
  Write-Host "Run the '_web: export bundle' task (or Deploy: WEB) first."
  exit 2
}

$localMatch = [regex]::Match((Get-Content $indexPath -Raw), $pattern)
if (-not $localMatch.Success) { Write-Host "No bundle reference in the local index.html." -ForegroundColor Red; exit 2 }
$local = $localMatch.Value

try {
  $body = (Invoke-WebRequest -Uri $site -UseBasicParsing -TimeoutSec 20).Content
} catch {
  Write-Host "Could not reach $site" -ForegroundColor Red
  Write-Host $_.Exception.Message
  exit 2
}
$liveMatch = [regex]::Match($body, $pattern)
if (-not $liveMatch.Success) { Write-Host "No bundle reference in the live page." -ForegroundColor Red; exit 2 }
$live = $liveMatch.Value

Write-Host ""
Write-Host ("  local  " + $local)
Write-Host ("  live   " + $live)
Write-Host ""
if ($local -eq $live) {
  Write-Host "LIVE. The site is serving the build in dist-web." -ForegroundColor Green
  exit 0
}
Write-Host "STALE. The site is NOT serving your build." -ForegroundColor Red
Write-Host "The upload probably succeeded and the domain did not move (see the note at the top"
Write-Host "of this file). Find the newest Production deployment and promote it:"
Write-Host ""
Write-Host "  cd sunroom-app/dist-web; vercel ls; vercel promote <newest deployment url>"
exit 1
