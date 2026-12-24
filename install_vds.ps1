# Installs Focus Studio on a Windows server, so that it runs day and night and opens from anywhere.
# In a PowerShell window that was opened with "Run as administrator":
#
#   irm https://raw.githubusercontent.com/bayraktar2215/hoi4-focus-studio/main/install_vds.ps1 | iex
#
# Everything goes into C:\FocusStudio, Python and git included; nothing else on the server is changed but one or two
# scheduled tasks and, with a domain name, a firewall rule for ports 80 and 443. Running it again repairs these and can
# add a domain name; drafts and settings stay. New versions of the studio come through its own Update button.
# To take it off again, download the file and run it with -Remove.
#
# Plain ASCII and Windows PowerShell 5.1 only, because that is what a fresh server has.
param(
    [string]$Domain,
    [string]$Root = "C:\FocusStudio",
    [int]$Port = 8765,
    [string]$Repository = "https://github.com/bayraktar2215/hoi4-focus-studio.git",
    [string]$Branch = "main",
    [switch]$Unattended,
    [switch]$Remove
)

function Install-FocusStudio {
    param([string]$Domain, [string]$Root, [int]$Port, [string]$Repository, [string]$Branch, [switch]$Unattended, [switch]$Remove)
    $ErrorActionPreference = "Stop"
    $ProgressPreference = "SilentlyContinue"  # the progress bar of 5.1 makes downloads many times slower
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

    $studio = Join-Path $Root "studio"
    $python = Join-Path $Root "python\python.exe"
    $git = Join-Path $Root "git\cmd\git.exe"
    $caddy = Join-Path $Root "caddy\caddy.exe"
    $taskName = "Focus Studio"
    $webTask = "Focus Studio HTTPS"
    $service = "S-1-5-19"  # LOCAL SERVICE: may use the network, but has no rights on the server. Its name depends on the language.

    function Say([string]$text) { Write-Host "  $text" }
    function Step([string]$text) { Write-Host ""; Write-Host "> $text" -ForegroundColor Yellow }

    $me = New-Object Security.Principal.WindowsPrincipal ([Security.Principal.WindowsIdentity]::GetCurrent())
    if (-not $me.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
        throw "Open PowerShell with 'Run as administrator' and try again. / PowerShell'i 'Yonetici olarak calistir' ile acip yeniden dene."
    }
    if ([Environment]::OSVersion.Version.Major -lt 10 -or $env:PROCESSOR_ARCHITECTURE -ne "AMD64") {
        throw "This needs 64-bit Windows Server 2016 / Windows 10 or newer. / 64 bit Windows Server 2016 / Windows 10 veya ustu gerekiyor."
    }

    function Stop-Studio {
        foreach ($name in $taskName, $webTask) {
            if (Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue) { Stop-ScheduledTask -TaskName $name }
        }
        Get-Process -Name python, caddy -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $python -or $_.Path -eq $caddy } | Stop-Process -Force
    }

    if ($Remove) {
        Stop-Studio
        foreach ($name in $taskName, $webTask) {
            if (Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue) { Unregister-ScheduledTask -TaskName $name -Confirm:$false }
        }
        Get-NetFirewallRule -DisplayName $webTask -ErrorAction SilentlyContinue | Remove-NetFirewallRule
        Say "Removed. Your drafts are still in $studio\drafts; delete $Root when you no longer need them."
        Say "Kaldirildi. Taslaklarin $studio\drafts klasorunde duruyor; gerekmiyorsa $Root klasorunu sil."
        return
    }

    function Get-Download([string]$url, [string]$file, [string]$sha256) {
        Invoke-WebRequest -Uri $url -OutFile $file -UseBasicParsing
        if ($sha256 -and (Get-FileHash -Path $file -Algorithm SHA256).Hash -ne $sha256) {
            Remove-Item $file
            throw "The download is damaged, try again. / Indirilen dosya bozuk, yeniden dene: $url"
        }
    }
    function Expand-Into([string]$zip, [string]$folder) {
        if (Test-Path $folder) { Remove-Item $folder -Recurse -Force }
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        [IO.Compression.ZipFile]::ExtractToDirectory($zip, $folder)
        Remove-Item $zip
    }
    function Get-Release([string]$repo, [string]$pattern, [string]$file) {
        $release = Invoke-RestMethod -Uri "https://api.github.com/repos/$repo/releases/latest" -UseBasicParsing
        $asset = $release.assets | Where-Object { $_.name -match $pattern } | Select-Object -First 1
        if (-not $asset) { throw "No download found at github.com/$repo" }
        Get-Download $asset.browser_download_url $file ("$($asset.digest)" -replace "^sha256:", "")
    }

    Step "Folder / Klasor: $Root"
    foreach ($folder in $Root, (Join-Path $Root "logs"), (Join-Path $Root "caddy\data")) { New-Item -ItemType Directory -Force -Path $folder | Out-Null }
    # Only administrators and the studio's own account: the folder holds the access key and the key for GitHub.
    & icacls.exe $Root /inheritance:r /grant:r "*S-1-5-32-544:(OI)(CI)F" "*S-1-5-18:(OI)(CI)F" "*${service}:(OI)(CI)RX" /Q | Out-Null
    if ($LASTEXITCODE) { throw "icacls failed ($LASTEXITCODE)" }
    Stop-Studio

    if (-not (Test-Path $python)) {
        Step "Python"
        $index = Invoke-RestMethod -Uri "https://www.python.org/ftp/python/index-windows.json" -UseBasicParsing
        $build = $index.versions | Where-Object { $_.id -eq "pythoncore-3.14-64" } | Select-Object -First 1
        if (-not $build) { throw "python.org no longer offers Python 3.14" }
        $zip = Join-Path $Root "python.zip"
        Get-Download $build.url $zip $build.hash.sha256
        Expand-Into $zip (Join-Path $Root "python")
        Say $build.'display-name'
    }
    if (-not (Test-Path $git)) {
        Step "git"
        $zip = Join-Path $Root "git.zip"
        Get-Release "git-for-windows/git" "^MinGit-[\d.]+-64-bit\.zip$" $zip
        Expand-Into $zip (Join-Path $Root "git")
        Say (& $git --version)
    }

    if (-not (Test-Path (Join-Path $studio "server.py"))) {
        Step "Focus Studio"
        & $git clone --quiet --branch $Branch -c core.autocrlf=false $Repository $studio
        if ($LASTEXITCODE) { throw "The studio could not be downloaded. / Studyo indirilemedi." }
    }
    $config = Join-Path $studio "config.json"
    if (-not (Test-Path $config)) {
        # The example mod is open until a mod is connected on the page.
        $settings = "{`n  `"modPath`": `"examples/demo_mod`",`n  `"port`": $Port`n}`n"
        [IO.File]::WriteAllText($config, $settings, (New-Object Text.UTF8Encoding $false))
    } else {
        $kept = Get-Content $config -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($kept.port) { $Port = $kept.port }
    }
    foreach ($folder in $studio, (Join-Path $Root "logs"), (Join-Path $Root "caddy\data")) {
        & icacls.exe $folder /grant "*${service}:(OI)(CI)M" /T /C /Q | Out-Null
        if ($LASTEXITCODE) { throw "icacls failed ($LASTEXITCODE)" }
    }

    function Add-Task([string]$name, [string]$program, [string]$arguments, [string]$folder, [string]$about) {
        $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
            -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew
        Register-ScheduledTask -TaskName $name -Description $about -Force -Settings $settings `
            -Action (New-ScheduledTaskAction -Execute $program -Argument $arguments -WorkingDirectory $folder) `
            -Trigger (New-ScheduledTaskTrigger -AtStartup) `
            -Principal (New-ScheduledTaskPrincipal -UserId $service -LogonType ServiceAccount) | Out-Null
        Start-ScheduledTask -TaskName $name
    }

    Step "Starts with Windows / Windows ile birlikte acilir"
    $log = Join-Path $Root "logs\studio.log"
    Add-Task $taskName $python "launch.py --log `"$log`"" $studio "Focus Studio on 127.0.0.1:$Port"
    $answers = $false
    foreach ($i in 1..90) {
        try {
            Invoke-WebRequest -Uri "http://127.0.0.1:$Port/" -UseBasicParsing -TimeoutSec 5 | Out-Null
            $answers = $true
        } catch {
            $answers = [bool]$_.Exception.Response  # asking for the key is an answer too
        }
        if ($answers) { break }
        Start-Sleep -Seconds 1
    }
    if (-not $answers) { throw "The studio did not start, see / Studyo acilmadi, bak: $log" }
    $key = (Get-Content (Join-Path $studio ".studio_token") -Raw).Trim()
    $local = "http://127.0.0.1:$Port/?token=$key"

    # ------------------------------------------------------------------------ from outside
    $webFile = Join-Path $Root "caddy\Caddyfile"
    $tailscale = @((Get-Command tailscale.exe -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source), "$env:ProgramFiles\Tailscale\tailscale.exe") |
        Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
    if (-not $Domain -and -not (Test-Path $webFile) -and -not $Unattended) {
        Write-Host ""
        Say "Do you have a domain name that points to this server? Type it (studio.example.com), or press Enter if not."
        Say "Bu sunucuya yonlendirilmis bir alan adin var mi? Yaz (studio.example.com), yoksa Enter'a bas."
        $Domain = Read-Host "  >"
    }
    $Domain = "$Domain".Trim().ToLowerInvariant() -replace "^https?://", "" -replace "/.*$", ""
    if ($Domain -and $Domain -notmatch "^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$") { throw "Not a domain name / Alan adi degil: $Domain" }
    $link = ""

    if ($Domain -or (Test-Path $webFile)) {
        Step "HTTPS"
        foreach ($i in 1..10) {  # our own Caddy was stopped a moment ago
            $busy = Get-NetTCPConnection -State Listen -LocalPort 80, 443 -ErrorAction SilentlyContinue | Select-Object -First 1
            if (-not $busy) { break }
            Start-Sleep -Seconds 1
        }
        if ($busy) {
            $who = (Get-Process -Id $busy.OwningProcess -ErrorAction SilentlyContinue).ProcessName
            $iis = Get-Service W3SVC -ErrorAction SilentlyContinue | Where-Object { $_.Status -eq "Running" }
            if ($iis) {
                throw ("The web server of Windows (IIS) uses port $($busy.LocalPort). If you do not need it, run the next line and then this installer again. / " +
                    "Windows'un web sunucusu (IIS) $($busy.LocalPort) numarali portu kullaniyor. Gerekmiyorsa alttaki satiri, sonra bu kurulumu yeniden calistir:" +
                    "`n`n  Stop-Service W3SVC; Set-Service W3SVC -StartupType Disabled`n")
            }
            throw ("Another program ($who) uses port $($busy.LocalPort). Stop it and run this again. / " +
                "$($busy.LocalPort) numarali portu baska bir program ($who) kullaniyor. Onu durdurup yeniden calistir.")
        }
        if (-not (Test-Path $caddy)) {
            $zip = Join-Path $Root "caddy.zip"
            Get-Release "caddyserver/caddy" "^caddy_[\d.]+_windows_amd64\.zip$" $zip
            Expand-Into $zip (Join-Path $Root "caddy\new")
            Move-Item (Join-Path $Root "caddy\new\caddy.exe") $caddy -Force
            Remove-Item (Join-Path $Root "caddy\new") -Recurse -Force
        }
        if ($Domain) {
            $data = (Join-Path $Root "caddy\data") -replace "\\", "/"
            $lines = "{", "`tadmin off", "`tpersist_config off", "`tstorage file_system `"$data`"", "}", "$Domain {", "`treverse_proxy 127.0.0.1:$Port", "}", ""
            [IO.File]::WriteAllText($webFile, ($lines -join "`n"), (New-Object Text.UTF8Encoding $false))
        } else {
            $Domain = (Get-Content $webFile | Where-Object { $_ -match "^\S+\.\S+ \{$" } | Select-Object -First 1) -replace " \{$", ""
        }
        if (-not (Resolve-DnsName -Name $Domain -ErrorAction SilentlyContinue)) {
            Write-Warning "$Domain has no address yet. Point it to this server at your domain provider; HTTPS then starts by itself."
            Write-Warning "$Domain henuz bir adrese gitmiyor. Alan adi saglayicinda bu sunucuya yonlendir; HTTPS kendiliginden baslar."
        }
        if (-not (Get-NetFirewallRule -DisplayName $webTask -ErrorAction SilentlyContinue)) {
            New-NetFirewallRule -DisplayName $webTask -Direction Inbound -Protocol TCP -LocalPort 80, 443 -Action Allow | Out-Null
        }
        Add-Task $webTask $caddy "run --config `"$webFile`" --adapter caddyfile" (Join-Path $Root "caddy") "HTTPS for Focus Studio at $Domain"
        $link = "https://$Domain/?token=$key"
        Say "If your provider has a firewall of its own, open ports 80 and 443 there too."
        Say "Sunucu saglayicinin ayrica guvenlik duvari varsa 80 ve 443 portlarini orada da ac."
    } elseif ($tailscale -and -not $Unattended) {
        Step "Tailscale"
        Say "If a link appears below, open it once and allow HTTPS. / Asagida bir baglanti cikarsa bir kez acip HTTPS'e izin ver."
        & $tailscale serve --bg $Port
        if (-not $LASTEXITCODE) {
            $name = ((& $tailscale status --json) -join "`n" | ConvertFrom-Json).Self.DNSName.TrimEnd(".")
            $link = "https://$name/?token=$key"
        }
    }

    Write-Host ""
    Write-Host "  Focus Studio is ready / hazir" -ForegroundColor Green
    if ($link) {
        Write-Host "  $link" -ForegroundColor Cyan
        Say "The link contains your access key: share it only with people you trust. / Baglanti erisim anahtarini icerir, yalnizca guvendigin kisilerle paylas."
        if ($link -like "*.ts.net/*") { Say "It opens on every device that is signed in to your Tailscale. / Tailscale hesabina giris yapmis her cihazda acilir." }
    } else {
        Write-Host "  $local" -ForegroundColor Cyan
        Say "This link opens only on the server itself. To open the studio on your phone or computer: install Tailscale"
        Say "(https://tailscale.com/download) here and there, sign in on both, and run this command again."
        Say "Bu baglanti yalnizca sunucunun kendisinde acilir. Telefonundan veya bilgisayarindan acmak icin hem buraya hem oraya"
        Say "Tailscale kur (https://tailscale.com/download), ikisinde de giris yap ve bu komutu yeniden calistir."
    }
    Say "Connect your mod with the cloud button at the top right. / Modunu sag ustteki bulut dugmesinden bagla."
}

Install-FocusStudio -Domain $Domain -Root $Root -Port $Port -Repository $Repository -Branch $Branch -Unattended:$Unattended -Remove:$Remove
