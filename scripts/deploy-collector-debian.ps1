<#
.SYNOPSIS
  Kirim collector terbaru ke VM Debian lalu restart, dengan satu kali SSH.
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\deploy-collector-debian.ps1
.NOTES
  Password VM diketik sendiri di prompt SSH; skrip tidak menyimpannya.
  Port 2222 = port forward VirtualBox ke SSH VM; ubah -Port bila berbeda.
#>
param(
  [string]$User = 'maul',
  [string]$VmHost = '127.0.0.1',
  [int]$Port = 2222
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Push-Location $root
try {
  foreach ($f in 'collector/collector.py', 'collector/security.py', 'collector/requirements.txt', 'scripts/debian-restart-collector.sh') {
    if (-not (Test-Path $f)) { throw "Berkas tidak ditemukan: $f" }
  }
  # Normalisasi akhir baris skrip bash ke LF agar jalan di Linux.
  $sh = Join-Path $root 'scripts/debian-restart-collector.sh'
  [IO.File]::WriteAllText($sh, ([IO.File]::ReadAllText($sh) -replace "`r`n", "`n"))

  Write-Output "Menyambung ke $User@${VmHost}:$Port. Ketik password VM saat diminta (satu kali)."
  # Pipa PowerShell 5.1 merusak data biner (arsip tar), jadi pipa dijalankan oleh cmd.exe.
  $bat = Join-Path $env:TEMP 'dctv-deploy-debian.cmd'
  $line = "tar -cf - -C collector collector.py security.py requirements.txt -C ../scripts debian-restart-collector.sh | ssh -p $Port -o StrictHostKeyChecking=accept-new $User@$VmHost ""mkdir -p ~/collector && tar -xf - -C ~/collector && bash ~/collector/debian-restart-collector.sh"""
  Set-Content -Path $bat -Value "@echo off`r`n$line" -Encoding ASCII
  try { cmd /c $bat } finally { Remove-Item $bat -ErrorAction SilentlyContinue }
  if ($LASTEXITCODE -ne 0) { throw "SSH/penyalinan gagal (kode $LASTEXITCODE)." }
  Write-Output 'Selesai. Beri tahu Claude agar sampel debian-vm di MySQL diperiksa.'
} finally { Pop-Location }
