param(
    [string]$Message = "",
    [switch]$SkipLocalBuild,
    [switch]$Force
)

$ErrorActionPreference = "Stop"

$envFile = Join-Path $PSScriptRoot ".env.deploy.local"
$cfg = @{}
if (Test-Path $envFile) {
    Get-Content $envFile | ForEach-Object {
        $line = $_.Trim()
        if ($line -and -not $line.StartsWith("#") -and $line.Contains("=")) {
            $idx = $line.IndexOf("=")
            $k = $line.Substring(0, $idx).Trim()
            $v = $line.Substring($idx + 1).Trim()
            $cfg[$k] = $v
        }
    }
}

$coolifyUrl = if ($env:COOLIFY_URL) { $env:COOLIFY_URL } else { $cfg["COOLIFY_URL"] }
$appUuid    = if ($env:COOLIFY_APP_UUID) { $env:COOLIFY_APP_UUID } else { $cfg["COOLIFY_APP_UUID"] }
$token      = if ($env:COOLIFY_TOKEN) { $env:COOLIFY_TOKEN } else { $cfg["COOLIFY_TOKEN"] }

if (-not $coolifyUrl -or -not $appUuid -or -not $token) {
    Write-Error "Nedostaje .env.deploy.local sa COOLIFY_URL, COOLIFY_APP_UUID i COOLIFY_TOKEN."
}

if (-not $SkipLocalBuild) {
    Write-Host "==> 1/4 Provera lokalnog builda (npm run build)..." -ForegroundColor Cyan
    npm run build
    if ($LASTEXITCODE -ne 0) { throw "Lokalni build nije uspeo." }
} else {
    Write-Host "==> 1/4 Preskočen lokalni build." -ForegroundColor DarkGray
}

Write-Host "==> 2/4 Provera Git statusa i slanje na GitHub (main)..." -ForegroundColor Cyan
$dirty = git status --porcelain
if ($dirty) {
    $commitMsg = if ($Message) { $Message } else { "chore: deploy $(Get-Date -Format 'yyyy-MM-dd HH:mm')" }
    git add -A
    git commit -m $commitMsg
    if ($LASTEXITCODE -ne 0) { throw "Git commit nije uspeo." }
}
git push origin main
if ($LASTEXITCODE -ne 0) { throw "Git push na origin main nije uspeo." }

Write-Host "==> 3/4 Pokretanje Coolify deploy-a ($appUuid)..." -ForegroundColor Cyan
$headers = @{
    Authorization = "Bearer $token"
    Accept        = "application/json"
}
$forceFlag = if ($Force) { "true" } else { "false" }
$deployUri = "$coolifyUrl/api/v1/deploy?uuid=$appUuid&force=$forceFlag"
$resp = Invoke-RestMethod -Method Post -Uri $deployUri -Headers $headers
$deploymentUuid = $resp.deployments[0].deployment_uuid
Write-Host "    Deploy pokrenut (deployment_uuid: $deploymentUuid)" -ForegroundColor Green

if ($deploymentUuid) {
    Write-Host "==> 4/4 Praćenje statusa builda na serveru..." -ForegroundColor Cyan
    for ($i = 0; $i -lt 60; $i++) {
        Start-Sleep -Seconds 3
        $dep = Invoke-RestMethod -Method Get -Uri "$coolifyUrl/api/v1/deployments/$deploymentUuid" -Headers $headers
        $st = $dep.status
        if ($st -eq "finished") {
            Write-Host "    USPEŠNO! Aplikacija je deploy-ovana i aktivna." -ForegroundColor Green
            exit 0
        } elseif ($st -eq "failed" -or $st -eq "cancelled-by-user") {
            Write-Error "Deploy nije uspeo (status: $st). Proverite logove u Coolify-ju."
        }
        Write-Host "    Status: $st..." -ForegroundColor DarkGray
    }
    Write-Warning "Build traje duže od 3 minuta — proverite napredak na $coolifyUrl"
}
