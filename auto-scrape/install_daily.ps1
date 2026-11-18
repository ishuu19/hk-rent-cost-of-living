# Run the portal scrape once a day at 08:00. Uses the Chrome profile that
# already passed the 28Hse / Spacious / Squarefoot check.
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$task = "HK-GFQR-auto-scrape"
$cmd = Join-Path $root "run_daily.cmd"
schtasks /Create /F /TN $task /SC DAILY /ST 08:00 /TR "`"$cmd`""
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Write-Host "Scheduled $task daily at 08:00"
