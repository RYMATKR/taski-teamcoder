<#
.SYNOPSIS
  Taski TeamCoder の常駐サーバーを Windows のタスクスケジューラで管理します。

.DESCRIPTION
  本家の `t3 service` は本家のリリースを自動ダウンロード・自動更新するため、派生版では使いません。
  このスクリプトはこのチェックアウトのサーバーを、派生版専用のデータ置き場で起動します。
  データ: ~/.taski-teamcoder（本家の ~/.t3 には触りません）

.EXAMPLE
  ./scripts/taski-service.ps1 build      # 画面（Web）をビルド
  ./scripts/taski-service.ps1 install    # ログオン時の自動起動を登録して起動
  ./scripts/taski-service.ps1 status     # 状態と接続先URL
  ./scripts/taski-service.ps1 pair       # スマホ用のペアリングリンクを発行
  ./scripts/taski-service.ps1 stop | start | restart | uninstall
#>
param(
  [Parameter(Mandatory = $true, Position = 0)]
  [ValidateSet("build", "install", "uninstall", "start", "stop", "restart", "status", "pair")]
  [string]$Command
)

$ErrorActionPreference = "Stop"
$TaskName = "TaskiTeamCoder"
$Repo = Split-Path -Parent $PSScriptRoot
$BaseDir = Join-Path $env:USERPROFILE ".taski-teamcoder"
$ServerEntry = Join-Path $Repo "apps\server\src\bin.ts"
$WebIndex = Join-Path $Repo "apps\web\dist\index.html"

function Get-Node {
  $node = Get-Command node -ErrorAction SilentlyContinue
  if (-not $node) { throw "node が見つかりません。Node.js をインストールしてください。" }
  return $node.Source
}

function Invoke-Vp {
  param([string[]]$Arguments)
  $vpBin = Join-Path $env:LOCALAPPDATA "vite-plus\data\1.10.0\bin"
  if (Test-Path $vpBin) { $env:PATH = "$vpBin;$env:PATH" }
  Push-Location $Repo
  try { & vp @Arguments; if ($LASTEXITCODE -ne 0) { throw "vp $($Arguments -join ' ') が失敗しました。" } }
  finally { Pop-Location }
}

function Get-ServeArguments {
  # conhost --headless keeps the console window hidden while the server runs.
  return @(
    "--headless", "`"$(Get-Node)`"", "`"$ServerEntry`"", "serve",
    "--base-dir", "`"$BaseDir`"", "--tailscale-serve", "--no-browser"
  ) -join " "
}

# Stopping the task ends only conhost; the server it started keeps the port. Stop the port's
# owner too, but only when its command line is this fork's server.
function Stop-Server {
  Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  $owners = Get-NetTCPConnection -LocalPort 3773 -State Listen -ErrorAction SilentlyContinue |
    Select-Object -ExpandProperty OwningProcess -Unique
  foreach ($owner in $owners) {
    $process = Get-CimInstance Win32_Process -Filter "ProcessId=$owner"
    if ($process.CommandLine -like "*$ServerEntry*" -and $process.CommandLine -like "*$BaseDir*") {
      Stop-Process -Id $owner -Force
    }
  }
}

switch ($Command) {
  "build" {
    Invoke-Vp @("run", "--filter", "@t3tools/web", "build")
    Write-Host "Web をビルドしました: $WebIndex"
  }
  "install" {
    if (-not (Test-Path $WebIndex)) { throw "先に build を実行してください（$WebIndex がありません）。" }
    New-Item -ItemType Directory -Force $BaseDir | Out-Null
    $action = New-ScheduledTaskAction -Execute "conhost.exe" -Argument (Get-ServeArguments) -WorkingDirectory $Repo
    $trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
    $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
      -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) `
      -MultipleInstances IgnoreNew
    Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings `
      -Description "Taski TeamCoder server ($Repo)" -Force | Out-Null
    Start-ScheduledTask -TaskName $TaskName
    Write-Host "自動起動を登録して起動しました。少し待ってから status で確認してください。"
  }
  "uninstall" {
    Stop-Server
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
    Write-Host "自動起動を解除しました（データ $BaseDir は残しています）。"
  }
  "start" { Start-ScheduledTask -TaskName $TaskName; Write-Host "起動しました。" }
  "stop" { Stop-Server; Write-Host "停止しました。" }
  "restart" {
    Stop-Server
    Start-Sleep -Seconds 2
    Start-ScheduledTask -TaskName $TaskName
    Write-Host "再起動しました。"
  }
  "status" {
    $task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    if (-not $task) { Write-Host "未登録です（install で登録）。"; break }
    $info = Get-ScheduledTaskInfo -TaskName $TaskName
    Write-Host "状態: $($task.State) / 前回起動: $($info.LastRunTime) / 結果: $($info.LastTaskResult)"
    $dns = (tailscale status --json | ConvertFrom-Json).Self.DNSName.TrimEnd(".")
    Write-Host "スマホから: https://$dns"
    tailscale serve status
  }
  "pair" {
    Push-Location $Repo
    try { & (Get-Node) $ServerEntry pair --base-dir $BaseDir --tailscale }
    finally { Pop-Location }
  }
}
