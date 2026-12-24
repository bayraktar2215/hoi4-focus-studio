# Runs install_vds.ps1 on a machine that may be thrown away afterwards (the Windows machine of GitHub Actions) and
# checks what it leaves. Needs administrator rights. Do not run it on a computer you use.
$ErrorActionPreference = "Stop"
if (-not $env:GITHUB_ACTIONS) { throw "Only for the machines of GitHub Actions" }
$here = Split-Path $PSScriptRoot
$root = "C:\FocusStudioTest"
$options = @{ Root = $root; Port = 8799; Unattended = $true }

function Check([string]$what, [bool]$good) {
    if ($good) { Write-Host "ok    $what" } else { Write-Host "FAIL  $what"; $script:failed = $true }
}
function Ask([string]$path, [string]$method = "GET", $body = $null) {
    $key = (Get-Content "$root\studio\.studio_token" -Raw).Trim()
    $more = if ($body) { @{ Body = ($body | ConvertTo-Json); ContentType = "application/json" } } else { @{} }
    Invoke-RestMethod -Uri "http://127.0.0.1:8799$path" -Method $method -Headers @{ "X-Studio-Token" = $key } -UseBasicParsing @more
}
function Wait-For([scriptblock]$what, [int]$seconds = 90) {
    foreach ($i in 1..$seconds) {
        try { if (& $what) { return $true } } catch { }
        Start-Sleep -Seconds 1
    }
    $false
}

# The studio of this commit, as a repository of its own whose newest version can be changed.
$source = "C:\studio-source"
& git clone --quiet --no-local $here $source
& git -C $source checkout --quiet -B main
# As the README says it, only into another folder and from this copy: a window of PowerShell runs the text through
# Invoke-Expression, and the question about a domain name is answered with Enter.
$text = (Get-Content "$here\install_vds.ps1" -Raw).Replace('"C:\FocusStudio"', "`"$root`"").Replace("= 8765", "= 8799").Replace('"https://github.com/bayraktar2215/hoi4-focus-studio.git"', "`"$source`"")
Set-Content C:\install.txt $text -Encoding ASCII
& powershell.exe -NoProfile -Command "function Read-Host { '' }; Get-Content C:\install.txt -Raw | Invoke-Expression"
Check "the page answers with its key" ((Invoke-WebRequest "http://127.0.0.1:8799/?token=$((Get-Content "$root\studio\.studio_token" -Raw).Trim())" -UseBasicParsing).Content -like "*</html>*")
$owner = Get-CimInstance Win32_Process -Filter "Name = 'python.exe'" | Where-Object { $_.ExecutablePath -like "$root*" } | ForEach-Object { (Invoke-CimMethod -InputObject $_ -MethodName GetOwnerSid).Sid } | Select-Object -Unique
Check "it runs as LOCAL SERVICE ($owner)" ("$owner" -eq "S-1-5-19")
$rights = (Get-Acl "$root\studio\.studio_token").Access | ForEach-Object { $_.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value } | Sort-Object -Unique
Check "only administrators and the service read the key ($rights)" ("$rights" -eq "S-1-5-18 S-1-5-19 S-1-5-32-544")
Check "the server listens on this machine only" (-not (Get-NetTCPConnection -State Listen -LocalPort 8799 | Where-Object { $_.LocalAddress -ne "127.0.0.1" }))
Check "it starts with Windows" ((Get-ScheduledTask "Focus Studio").Triggers[0].CimClass.CimClassName -eq "MSFT_TaskBootTrigger")

# A mod from GitHub: any public repository shows that git works for the service. This one is itself a mod in a folder of its own.
Ask "/api/link/connect" "POST" @{ repo = "bayraktar2215/hoi4-focus-studio" } | Out-Null
Wait-For { -not (Ask "/api/link").job } | Out-Null
$link = Ask "/api/link"
Check "git reaches GitHub as the service: $($link.error)" ($link.git -and (Test-Path "$root\studio\mods") -and "$($link.error)" -notmatch "GitHub'a|could not be reached|git")

# An update, a broken one and a second run of the installer.
& git -C $source -c user.name=T -c user.email=t@example.com commit --quiet --allow-empty -m "Next version"
$next = & git -C $source rev-parse HEAD
Check "the new version is offered" ((Ask "/api/update?force=1").new -eq $next)
Ask "/api/update" "POST" @{ go = 1 } | Out-Null
Check "it is installed and runs" (Wait-For { $u = Ask "/api/update"; $u.now -eq $next -and $u.last.ok })
Set-Content "$source\server.py" "def (" -Encoding ASCII
& git -C $source -c user.name=T -c user.email=t@example.com commit --quiet -am "Broken version"
Check "the broken version is offered" ((Ask "/api/update?force=1").new -and $true)
Ask "/api/update" "POST" @{ go = 1 } | Out-Null
Check "the old version is back" (Wait-For { $u = Ask "/api/update"; $u.now -eq $next -and $u.last.ok -eq $false })
Set-Content "$root\studio\drafts\note.txt" "mine"
$key = Get-Content "$root\studio\.studio_token" -Raw
if ((Get-Service W3SVC -ErrorAction SilentlyContinue).Status -eq "Running") {
    $said = try { & "$here\install_vds.ps1" @options -Domain "studio.example.invalid"; "" } catch { "$_" }
    Check "it says that IIS is in the way" ($said -like "*IIS*Stop-Service W3SVC*" -and -not (Test-Path "$root\caddy\Caddyfile"))
    Check "the studio runs all the same" ((Ask "/api/update").now -eq $next)
    Stop-Service W3SVC
}
& "$here\install_vds.ps1" @options -Domain "studio.example.invalid"
Check "a second run keeps drafts and key" ((Test-Path "$root\studio\drafts\note.txt") -and $key -eq (Get-Content "$root\studio\.studio_token" -Raw))
Check "Caddy listens on 80 and 443" (Wait-For { (Get-NetTCPConnection -State Listen -LocalPort 80, 443 -ErrorAction SilentlyContinue | Select-Object -ExpandProperty LocalPort -Unique).Count -eq 2 } 30)
& "$here\install_vds.ps1" @options -Remove
Check "removed" (-not (Get-ScheduledTask "Focus Studio*") -and -not (Get-Process python, caddy -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$root*" }) -and (Test-Path "$root\studio\drafts\note.txt"))

# The two starters for a computer at home.
Copy-Item "$here\*" (New-Item -ItemType Directory "C:\studio home").FullName -Recurse
Set-Content "C:\studio home\config.json" '{"openBrowser": false, "updateCheck": false, "modPath": "examples/demo_mod"}' -Encoding ASCII
function Test-Page([int]$port) { try { Invoke-WebRequest "http://127.0.0.1:$port/" -UseBasicParsing -TimeoutSec 5 | Out-Null; $true } catch { [bool]$_.Exception.Response } }
$cmd = Start-Process cmd.exe -ArgumentList '/c ""C:\studio home\run_studio.cmd" --port 8797"' -PassThru -RedirectStandardOutput C:\cmd.txt -RedirectStandardError C:\cmd_errors.txt
Check "run_studio.cmd opens the studio" (Wait-For { Test-Page 8797 } 40)
& taskkill.exe /PID $cmd.Id /T /F | Out-Null
$ps = Start-Process powershell.exe -ArgumentList '-NoProfile -ExecutionPolicy Bypass -File "C:\studio home\start_studio.ps1" --port 8796' -PassThru -RedirectStandardOutput C:\ps.txt -RedirectStandardError C:\ps_errors.txt
Check "start_studio.ps1 opens the studio" (Wait-For { Test-Page 8796 } 40)
& taskkill.exe /PID $ps.Id /T /F | Out-Null
$out = cmd.exe /c '"C:\studio home\run_studio.cmd" --no-such-option < nul' 2>&1
Check "run_studio.cmd stops at a wrong option ($LASTEXITCODE)" ($LASTEXITCODE -eq 2)
if ($failed) { foreach ($file in "$root\logs\studio.log", "C:\cmd.txt", "C:\cmd_errors.txt", "C:\ps.txt", "C:\ps_errors.txt") { Write-Host "---- $file"; Get-Content $file -Tail 40 } }
# Always with a code of its own: GitHub otherwise takes the one of the last program, which was meant to fail.
exit [int][bool]$failed
