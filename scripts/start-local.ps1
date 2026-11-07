<#
.SYNOPSIS
  Menjalankan backend dan collector laptop TANPA jendela, dengan log di folder logs.
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\start-local.ps1
  powershell -ExecutionPolicy Bypass -File scripts\start-local.ps1 -Restart
  powershell -ExecutionPolicy Bypass -File scripts\start-local.ps1 -Frontend
.NOTES
  Tanpa jendela berarti tidak ada konsol yang bisa terklik dan menjeda proses (di Windows,
  mengklik atau menyeleksi teks di konsol menjeda program di dalamnya).
  Prasyarat: Laragon (MySQL) sudah menyala. Hentikan dengan scripts\stop-local.ps1.
  -Restart  hentikan dulu yang sedang berjalan lalu mulai ulang (data semua sumber hilang sekitar 15 detik).
  -Frontend ikut menjalankan Vite (http://localhost:5173) tanpa jendela.
#>
param([switch]$Restart, [switch]$Frontend)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$logs = Join-Path $root 'logs'
New-Item -ItemType Directory -Force $logs | Out-Null

function Get-BackendProcess {
  $c = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $c) { return $null }
  $p = Get-CimInstance Win32_Process -Filter "ProcessId=$($c.OwningProcess)"
  if ($p -and $p.Name -eq 'node.exe' -and $p.CommandLine -match 'server\.js') { return $p }
  return $null
}
function Get-CollectorProcesses {
  Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'collector\.py' -and $_.Name -match 'python' }
}

if (-not (Test-NetConnection 127.0.0.1 -Port 3306 -InformationLevel Quiet -WarningAction SilentlyContinue)) {
  throw 'MySQL (port 3306) belum menyala. Buka Laragon lalu klik Start All.'
}
if (-not (Test-Path (Join-Path $root 'be\.env'))) { throw 'be\.env tidak ada. Salin be\.env.example menjadi be\.env lalu isi nilainya.' }

if ($Restart) {
  $b = Get-BackendProcess
  if ($b) { Stop-Process -Id $b.ProcessId -Force; Write-Output "Backend lama dihentikan (PID $($b.ProcessId))." }
  Get-CollectorProcesses | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Start-Sleep -Seconds 2
}

# Backend
$existing = Get-BackendProcess
if ($existing) {
  Write-Output "Backend sudah berjalan (PID $($existing.ProcessId)); dilewati. Pakai -Restart untuk memulai ulang."
} else {
  $node = (Get-Command node -ErrorAction Stop).Source
  Start-Process -FilePath $node -ArgumentList 'src/server.js' -WorkingDirectory (Join-Path $root 'be') -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $logs 'backend.log') -RedirectStandardError (Join-Path $logs 'backend.err.log')
  Write-Output 'Backend dijalankan; menunggu port 3000 (bisa sampai sekitar 30 detik) ...'
  $ok = $false
  for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Seconds 3
    if (Test-NetConnection 127.0.0.1 -Port 3000 -InformationLevel Quiet -WarningAction SilentlyContinue) { $ok = $true; break }
  }
  if (-not $ok) { throw "Backend tidak terbuka di port 3000. Lihat $logs\backend.err.log dan $logs\backend.log." }
  $b = Get-BackendProcess
  Write-Output "Backend siap di port 3000 (PID $($b.ProcessId))."
}

# Collector laptop
$collectorDir = Join-Path $root 'collector'
$python = Join-Path $collectorDir '.venv\Scripts\python.exe'
if (-not (Test-Path $python) -or -not (Test-Path (Join-Path $collectorDir '.env'))) {
  Write-Output 'Collector laptop dilewati: collector\.venv atau collector\.env belum ada.'
} elseif (Get-CollectorProcesses) {
  Write-Output 'Collector laptop sudah berjalan; dilewati.'
} else {
  Start-Process -FilePath $python -ArgumentList 'collector.py' -WorkingDirectory $collectorDir -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $logs 'collector-laptop.log') -RedirectStandardError (Join-Path $logs 'collector-laptop.err.log')
  Write-Output 'Collector laptop dijalankan.'
}

# Frontend (opsional)
if ($Frontend) {
  $up = (Test-NetConnection ::1 -Port 5173 -InformationLevel Quiet -WarningAction SilentlyContinue) -or (Test-NetConnection 127.0.0.1 -Port 5173 -InformationLevel Quiet -WarningAction SilentlyContinue)
  if ($up) { Write-Output 'Frontend sudah berjalan di port 5173; dilewati.' } else {
    $npm = (Get-Command npm.cmd -ErrorAction Stop).Source
    Start-Process -FilePath $npm -ArgumentList 'run', 'dev' -WorkingDirectory (Join-Path $root 'fe') -WindowStyle Hidden `
      -RedirectStandardOutput (Join-Path $logs 'frontend.log') -RedirectStandardError (Join-Path $logs 'frontend.err.log')
    Write-Output 'Frontend dijalankan di http://localhost:5173 (tunggu beberapa detik).'
  }
}

Start-Sleep -Seconds 10
Write-Output ''
Write-Output "Selesai. Log ada di $logs. Buka http://localhost:5173 (login) untuk melihat dashboard."
Write-Output 'Hentikan semuanya dengan: powershell -ExecutionPolicy Bypass -File scripts\stop-local.ps1'
