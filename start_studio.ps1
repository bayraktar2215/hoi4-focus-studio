# Starts Focus Studio in this window, like run_studio.cmd but without opening the browser. Extra arguments go to server.py, for example: .\start_studio.ps1 --port 9000
$ErrorActionPreference = "Stop"

$py = Get-Command python -ErrorAction SilentlyContinue |
    Where-Object { $_.Source -notlike "*\WindowsApps\*" } |
    Select-Object -First 1
if (-not $py) {
    Write-Error "Python not found. Install Python 3.10 or newer from https://www.python.org / Python bulunamadi, 3.10 veya ustunu kur."
    exit 1
}

& $py.Source (Join-Path $PSScriptRoot "launch.py") @args
exit $LASTEXITCODE
