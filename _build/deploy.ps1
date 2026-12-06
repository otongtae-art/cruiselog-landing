# 크루즈알리미 사이트 무인 배포 스크립트
#
# 작업 스케줄러가 부르는 것: powershell -NoProfile -ExecutionPolicy Bypass -File _build\deploy.ps1
# 순서: 정지 확인 → 생성·검사(build.py) → 반영 → 커밋 → push(=Vercel 자동 배포) → 배포 뒤 확인 → 이상하면 되돌림
#
# config.json 의 deploy.mode 가 "practice"(연습)이면 생성·검사까지만 하고 반영·커밋·push는 건너뛴다.
# deploy.paused 가 true 이면 아무것도 하지 않는다(정지 스위치).
# 같은 단계가 max_consecutive_failures 번 연속 실패하면 스스로 멈춘다(_build\logs\STOPPED 파일). 지우면 다시 돈다.

param(
    [switch]$Practice   # 설정과 관계없이 연습 모드로 돌린다
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$env:PYTHONIOENCODING = "utf-8"

$BuildDir = $PSScriptRoot
$Root = Split-Path $BuildDir -Parent
$LogDir = Join-Path $BuildDir "logs"
$StateFile = Join-Path $LogDir "deploy-state.json"
$StopFile = Join-Path $LogDir "STOPPED"
$LogFile = Join-Path $LogDir ("deploy-" + (Get-Date -Format "yyyy-MM") + ".log")
New-Item -ItemType Directory -Force $LogDir | Out-Null

function Write-Log([string]$Text) {
    $line = "[" + (Get-Date -Format "yyyy-MM-dd HH:mm:ss") + "] " + $Text
    Write-Output $line
    Add-Content -Path $LogFile -Value $line -Encoding utf8
}

function Get-State {
    if (Test-Path $StateFile) { return Get-Content $StateFile -Raw -Encoding utf8 | ConvertFrom-Json }
    return [pscustomobject]@{ failures = 0; last_ok = ""; last_error = "" }
}

function Save-State($State) {
    $State | ConvertTo-Json | Set-Content -Path $StateFile -Encoding utf8
}

function Register-Failure([string]$Reason, [int]$Limit) {
    $state = Get-State
    $state.failures = [int]$state.failures + 1
    $state.last_error = (Get-Date -Format "yyyy-MM-dd HH:mm") + " " + $Reason
    Save-State $state
    Write-Log ("실패(" + $state.failures + "/" + $Limit + "): " + $Reason)
    if ($state.failures -ge $Limit) {
        Set-Content -Path $StopFile -Value ("연속 실패로 정지: " + $Reason) -Encoding utf8
        Write-Log "연속 실패 한도에 닿아 정지했다. 원인을 고친 뒤 _build\logs\STOPPED 를 지우면 다시 돈다."
    }
    exit 1
}

function Invoke-Git([string[]]$GitArgs) {
    $output = & git -C $Root @GitArgs 2>&1
    if ($LASTEXITCODE -ne 0) { throw ("git " + ($GitArgs -join " ") + " 실패: " + ($output -join " ")) }
    return $output
}

# ── 설정 읽기 ──────────────────────────────────────────────────────────
$config = Get-Content (Join-Path $BuildDir "config.json") -Raw -Encoding utf8 | ConvertFrom-Json
$deploy = $config.deploy
$limit = [int]$deploy.max_consecutive_failures
$mode = if ($Practice) { "practice" } else { [string]$deploy.mode }
$siteUrl = ([string]$config.site_url).TrimEnd("/")

Write-Log ("배포 시작 · 모드 " + $mode)

if ($deploy.paused) { Write-Log "정지 스위치(deploy.paused)가 켜져 있어 아무것도 하지 않는다."; exit 0 }
if (Test-Path $StopFile) { Write-Log ("정지 상태다: " + (Get-Content $StopFile -Raw)); exit 0 }

# ── 1. 저장소 상태 확인 ────────────────────────────────────────────────
try {
    $remote = (Invoke-Git @("remote", "get-url", "origin")) -join ""
    if ($remote -notmatch "github\.com[:/]otongtae-art/cruiselog-landing") { throw "원격 저장소가 예상과 다름: $remote" }
    $branch = (Invoke-Git @("rev-parse", "--abbrev-ref", "HEAD")) -join ""
    if ($branch -ne "main") { throw "main 갈래가 아님: $branch" }
    # 손으로 고친 파일이 커밋되지 않은 채 남아 있으면 섞이지 않게 멈춘다(data/ 우편함은 예외).
    $dirty = Invoke-Git @("status", "--porcelain") | Where-Object { $_ -and ($_.Substring(3) -notmatch "^data/") }
    if ($mode -eq "live" -and $dirty) { throw ("커밋되지 않은 손 작업이 있다: " + (($dirty | Select-Object -First 5) -join ", ")) }
} catch {
    Register-Failure $_.Exception.Message $limit
}

# ── 2. 생성과 검사 ────────────────────────────────────────────────────
$buildArgs = @((Join-Path $BuildDir "build.py"))
if ($mode -eq "live") { $buildArgs += "--apply" }
& python @buildArgs
$buildCode = $LASTEXITCODE
$report = Get-Content (Join-Path $BuildDir "_out\report.json") -Raw -Encoding utf8 | ConvertFrom-Json
if ($buildCode -ne 0) { Register-Failure ("생성 결과 검사 실패: " + ($report.errors -join " / ")) $limit }
if ($report.skipped.Count -gt 0) { Write-Log ("건너뛴 정보 파일 " + $report.skipped.Count + "건(주간 보고에 올림)") }

if ($mode -ne "live") {
    Write-Log ("연습 모드: 생성·검사 통과(" + $report.page_count + "장). 반영·커밋·push는 건너뜀. 결과: " + $report.out)
    $state = Get-State; $state.failures = 0; Save-State $state
    exit 0
}

# ── 3. 커밋 ───────────────────────────────────────────────────────────
try {
    Invoke-Git @("add", "-A") | Out-Null
    $staged = Invoke-Git @("diff", "--cached", "--name-only")
    if (-not $staged) {
        Write-Log "바뀐 것이 없어 배포하지 않는다."
        $state = Get-State; $state.failures = 0; Save-State $state
        exit 0
    }
    $before = (Invoke-Git @("rev-parse", "HEAD")) -join ""
    $message = "사이트 자동 갱신 " + (Get-Date -Format "yyyy-MM-dd HH:mm") + " · 페이지 " + $report.page_count + "장"
    Invoke-Git @("commit", "-q", "-m", $message) | Out-Null
} catch {
    Register-Failure $_.Exception.Message $limit
}

# ── 4. push (Vercel이 GitHub main과 연결돼 있어 push가 곧 배포다) ───────
try {
    # 이 PC에는 GitHub 계정이 둘 저장돼 있다. gh 에서 쓰는 otongtae-art 계정으로 고정해 보낸다.
    Invoke-Git @("-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential", "push", "origin", "main") | Out-Null
    Write-Log "push 완료. Vercel 배포를 기다린다."
} catch {
    # push가 안 됐으면 사이트는 그대로다. 로컬 커밋은 다음 실행 때 함께 나간다.
    Register-Failure $_.Exception.Message $limit
}

# ── 5. 배포 뒤 확인 ───────────────────────────────────────────────────
Start-Sleep -Seconds ([int]$deploy.smoke_wait_seconds)
$problems = @()
$checks = @("/", "/about", "/privacy", "/partners", "/sitemap.xml")
foreach ($path in $checks) {
    try {
        $response = Invoke-WebRequest -Uri ($siteUrl + $path) -UseBasicParsing -TimeoutSec 30 -Headers @{ "Cache-Control" = "no-cache" }
        if ($response.StatusCode -ne 200) { $problems += "$path 응답 " + $response.StatusCode }
        if ($path -eq "/partners") {
            $robots = $response.Headers["X-Robots-Tag"]
            if ($robots -notmatch "noindex" -or $response.Content -notmatch 'name="robots" content="[^"]*noindex') { $problems += "/partners 검색 차단이 사라짐" }
        }
    } catch {
        $problems += "$path 열리지 않음: " + $_.Exception.Message
    }
}

if ($problems.Count -gt 0) {
    Write-Log ("배포 뒤 확인 실패: " + ($problems -join " / "))
    # 되돌리기: 직전 커밋 내용으로 새 커밋을 만들어 다시 push한다(기록은 지우지 않는다).
    try {
        Invoke-Git @("revert", "--no-edit", "HEAD") | Out-Null
        Invoke-Git @("-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential", "push", "origin", "main") | Out-Null
        Write-Log ("직전 상태(" + $before.Substring(0, 7) + ")로 되돌리는 커밋을 보냈다.")
    } catch {
        Write-Log ("되돌리기도 실패: " + $_.Exception.Message + " — Vercel 관리 화면에서 직전 배포를 다시 지정해야 한다.")
    }
    Register-Failure "배포 뒤 확인 실패" $limit
}

$state = Get-State
$state.failures = 0
$state.last_ok = (Get-Date -Format "yyyy-MM-dd HH:mm") + " 페이지 " + $report.page_count + "장"
Save-State $state
Write-Log "배포 완료."
exit 0
