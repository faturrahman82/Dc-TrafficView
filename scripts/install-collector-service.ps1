<#
.SYNOPSIS
  Kirim collector terbaru ke satu VM lalu pasang sebagai service systemd.
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\install-collector-service.ps1 -Target debian
  powershell -ExecutionPolicy Bypass -File scripts\install-collector-service.ps1 -Target ubuntu-web
  powershell -ExecutionPolicy Bypass -File scripts\install-collector-service.ps1 -Target ubuntu-db
.NOTES
  Password VM diketik sendiri di prompt SSH dan prompt sudo; skrip tidak menyimpannya.
  Yang dibutuhkan di VM: folder ~/collector berisi .env (SOURCE_ID, AGENT_TOKEN) dan .venv.
#>
param(
  [Parameter(Mandatory)][ValidateSet('debian', 'ubuntu-web', 'ubuntu-db')][string]$Target,
  [string]$User,
  [string]$VmHost,
  [int]$Port
)
$ErrorActionPreference = 'Stop'

$defaults = @{
  'debian'     = @{ User = 'maul';     VmHost = '127.0.0.1';      Port = 2222 }
  'ubuntu-web' = @{ User = 'vboxuser'; VmHost = '192.168.56.103'; Port = 22 }
  'ubuntu-db'  = @{ User = 'vboxuser'; VmHost = '192.168.56.104'; Port = 22 }
}
if (-not $User)   { $User   = $defaults[$Target].User }
if (-not $VmHost) { $VmHost = $defaults[$Target].VmHost }
if (-not $Port)   { $Port   = $defaults[$Target].Port }

$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Push-Location $root
try {
  foreach ($f in 'collector/collector.py', 'collector/security.py', 'collector/requirements.txt', 'scripts/vm-install-collector-service.sh') {
    if (-not (Test-Path $f)) { throw "Berkas tidak ditemukan: $f" }
  }
  $sh = Join-Path $root 'scripts/vm-install-collector-service.sh'
  [IO.File]::WriteAllText($sh, ([IO.File]::ReadAllText($sh) -replace "`r`n", "`n"))

  Write-Output "[$Target] Memeriksa koneksi ke ${VmHost}:$Port ..."
  if (-not (Test-NetConnection -ComputerName $VmHost -Port $Port -InformationLevel Quiet -WarningAction SilentlyContinue)) {
    throw "Port $Port di $VmHost tidak terbuka. Pastikan VM menyala dan adapter jaringannya benar."
  }

  # Langkah 1: salin berkas. Pipa dijalankan cmd.exe karena PowerShell 5.1 merusak data biner.
  Write-Output "[$Target] Langkah 1/2: menyalin berkas. Ketik password VM saat diminta."
  $bat = Join-Path $env:TEMP 'dctv-install-service.cmd'
  $line = "tar -cf - -C collector collector.py security.py requirements.txt -C ../scripts vm-install-collector-service.sh | ssh -p $Port -o StrictHostKeyChecking=accept-new $User@$VmHost ""mkdir -p ~/collector && tar -xf - -C ~/collector"""
  Set-Content -Path $bat -Value "@echo off`r`n$line" -Encoding ASCII
  try { cmd /c $bat } finally { Remove-Item $bat -ErrorAction SilentlyContinue }
  if ($LASTEXITCODE -ne 0) { throw "Penyalinan gagal (kode $LASTEXITCODE)." }

  # Langkah 2: pasang service. -t memberi terminal agar sudo bisa meminta password.
  Write-Output "[$Target] Langkah 2/2: memasang service. Ketik password VM, lalu password sudo (sama) bila diminta."
  ssh -t -p $Port "$User@$VmHost" 'sudo bash ~/collector/vm-install-collector-service.sh'
  if ($LASTEXITCODE -ne 0) { throw "Pemasangan service gagal (kode $LASTEXITCODE)." }
  Write-Output "[$Target] Selesai. Beri tahu Claude agar data masuk diperiksa di MySQL."
} finally { Pop-Location }
