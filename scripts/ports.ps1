<#
  What's running for this project, and stop it.

    .\scripts\ports.ps1          # list only
    .\scripts\ports.ps1 -Kill    # stop them

  Two lookups on purpose:

  PORTS tell you what is reachable, but they are not enough to stop anything.
  uvicorn --reload is a parent that respawns its child, so killing the process
  that actually holds :8000 just makes a new one. And Celery holds no port at
  all — it is a Redis consumer — so a port sweep misses it entirely.

  So the kill matches this repo's own COMMAND LINES instead, and taskkill /T
  takes the tree. The 3D renderer is the one exception and comes from its port:
  it runs as a bare `node ./server.js`, so its command line names no repo at all.

  The command-line match is also why it will not touch someone else's Metro on
  :8081: it only kills processes whose command line points into this repo.

  Redis (:6379) is listed and never killed — it is a Windows service.
#>
param([switch]$Kill)

$repo = (Resolve-Path "$PSScriptRoot\..").Path
# This script AND the task shell that launched it both match the repo path below
# (it is in their own command line). taskkill /T on the parent takes this script
# down mid-loop, so everything after it in the list survives. Skip both.
$me = @($PID, (Get-CimInstance Win32_Process -Filter "ProcessId=$PID").ParentProcessId)
$ports = @{ 8000 = 'API (uvicorn)'; 3001 = '3D renderer'; 8081 = 'Expo / Metro'; 6379 = 'Redis (service)' }
$portPids = @{}

Write-Host "`nPorts" -ForegroundColor Cyan
foreach ($port in $ports.Keys | Sort-Object) {
    $conn = Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($conn) {
        $proc = Get-Process -Id $conn.OwningProcess -ErrorAction SilentlyContinue
        $portPids[$port] = $conn.OwningProcess
        Write-Host ("  {0,-5} {1,-16} pid {2,-7} {3}" -f $port, $ports[$port], $conn.OwningProcess, $proc.ProcessName)
    } else {
        Write-Host ("  {0,-5} {1,-16} -" -f $port, $ports[$port]) -ForegroundColor DarkGray
    }
}

# Everything this repo started, port or not. -like on the repo path is what keeps
# the blast radius inside this project.
$all = Get-CimInstance Win32_Process |
    Where-Object { $_.CommandLine -and ($_.CommandLine -like "*$repo*" -or $_.CommandLine -like '*app.worker.celery_app*') } |
    Where-Object { $me -notcontains $_.ProcessId }

# Roots only. Metro spawns a dozen jest-workers and Celery/uvicorn each wrap
# themselves in a launcher, so the raw list is unreadable — and listing children
# is pointless when taskkill /T takes the tree from the root anyway.
$pids = $all.ProcessId
$mine = @($all | Where-Object { $pids -notcontains $_.ParentProcessId })

# The renderer is started as a bare `node ./server.js` — its CWD is what puts it
# in this repo, and CWD is not in the command line, so the match above never sees
# it. Its port is the only handle we have.
if ($portPids[3001] -and $pids -notcontains $portPids[3001]) {
    $mine += Get-CimInstance Win32_Process -Filter "ProcessId=$($portPids[3001])"
}

Write-Host "`nProject processes" -ForegroundColor Cyan
if (-not $mine) { Write-Host '  none' -ForegroundColor DarkGray }
foreach ($p in $mine) {
    Write-Host ("  pid {0,-7} {1,-12} {2}" -f $p.ProcessId, $p.Name, ($p.CommandLine -replace [regex]::Escape($repo), '.').Substring(0, [Math]::Min(110, ($p.CommandLine -replace [regex]::Escape($repo), '.').Length)))
}

if (-not $Kill) {
    if ($mine) { Write-Host "`nRe-run with -Kill to stop these.`n" -ForegroundColor Yellow }
    return
}

Write-Host ''
foreach ($p in $mine) {
    # /T for the tree (uvicorn's reloader child), /F because they ignore CTRL_BREAK
    # when they were not started from an interactive console.
    taskkill /PID $p.ProcessId /T /F 2>&1 | Out-Null
    Write-Host "  killed pid $($p.ProcessId) ($($p.Name))" -ForegroundColor Green
}
Write-Host ''
