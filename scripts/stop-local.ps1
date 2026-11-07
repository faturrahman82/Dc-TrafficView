<#
.SYNOPSIS
  Menghentikan backend dan collector laptop yang dijalankan oleh scripts\start-local.ps1.
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\stop-local.ps1
  powershell -ExecutionPolicy Bypass -File scripts\stop-local.ps1 -Frontend
.NOTES
  Hanya menghentikan proses yang dikenali (node src/server.js di port 3000 dan python collector.py).
  -Frontend ikut menghentikan Vite. MySQL/Laragon tidak disentuh.
#>
param([switch]$Frontend)
$ErrorActionPreference = 'Stop'

$c = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if ($c) {
  $p = Get-CimInstance Win32_Process -Filter "ProcessId=$($c.OwningProcess)"
  if ($p -and $p.Name -eq 'node.exe' -and $p.CommandLine -match 'server\.js') {
    Stop-Process -Id $p.ProcessId -Force; Write-Output "Backend dihentikan (PID $($p.ProcessId))."
  } else { Write-Output 'Port 3000 dipakai proses lain; tidak dihentikan.' }
} else { Write-Output 'Backend tidak sedang berjalan.' }

$collectors = Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'collector\.py' -and $_.Name -match 'python' }
if ($collectors) {
  foreach ($x in $collectors) { Stop-Process -Id $x.ProcessId -Force -ErrorAction SilentlyContinue }
  Write-Output "Collector laptop dihentikan ($(@($collectors).Count) proses)."
} else { Write-Output 'Collector laptop tidak sedang berjalan.' }

if ($Frontend) {
  $vite = Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -match 'vite' }
  if ($vite) { foreach ($x in $vite) { Stop-Process -Id $x.ProcessId -Force -ErrorAction SilentlyContinue }; Write-Output 'Frontend (Vite) dihentikan.' } else { Write-Output 'Frontend tidak sedang berjalan.' }
}
