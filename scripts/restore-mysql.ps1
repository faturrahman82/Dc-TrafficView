<#
.SYNOPSIS
  Pulihkan berkas backup .sql ke database tujuan lalu bandingkan jumlah baris tiap tabel.
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\restore-mysql.ps1 -File backups\dctrafficview-20261107-100000.sql
.NOTES
  Default tujuan adalah database uji `dctrafficview_restore_test` (dibuat ulang tiap dijalankan).
  Memulihkan ke database proyek memerlukan -Force karena menimpa isinya.
#>
param(
  [Parameter(Mandatory)][string]$File,
  [string]$TargetDb = 'dctrafficview_restore_test',
  [string]$SourceDb = 'dctrafficview',
  [string]$DbHost = '127.0.0.1',
  [int]$DbPort = 3306,
  [string]$DbUser = 'root',
  [switch]$Force,
  [switch]$KeepTarget,
  [string]$MysqlBin
)
$ErrorActionPreference = 'Stop'

function Find-MysqlTool($name) {
  if ($MysqlBin) { return (Join-Path $MysqlBin "$name.exe") }
  $cmd = Get-Command $name -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  $found = Get-ChildItem 'C:\laragon\bin\mysql','D:\laragon\bin\mysql' -Recurse -Filter "$name.exe" -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($found) { return $found.FullName }
  throw "$name.exe tidak ditemukan. Gunakan -MysqlBin <folder bin MySQL>."
}

if (-not (Test-Path $File)) { throw "Berkas backup tidak ditemukan: $File" }
if ($TargetDb -notmatch '^[A-Za-z0-9_]{1,64}$') { throw 'Nama database tujuan hanya boleh huruf, angka, dan garis bawah.' }
if ($TargetDb -eq $SourceDb -and -not $Force) { throw "Tujuan sama dengan database proyek ($SourceDb). Tambahkan -Force bila memang ingin menimpa." }

$mysql = Find-MysqlTool 'mysql'
$conn = @("--host=$DbHost", "--port=$DbPort", "--user=$DbUser", '--default-character-set=utf8mb4')
$env:MYSQL_PWD = $env:DB_PASSWORD
function Invoke-Sql($sql, $db) {
  $args2 = $conn + @('--batch', '--skip-column-names', '-e', $sql)
  if ($db) { $args2 += $db }
  $out = & $mysql @args2
  if ($LASTEXITCODE -ne 0) { throw "Perintah MySQL gagal: $sql" }
  return $out
}

try {
  Invoke-Sql "DROP DATABASE IF EXISTS ``$TargetDb``; CREATE DATABASE ``$TargetDb`` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;" $null | Out-Null
  # Pakai pengalihan input shell agar berkas besar tidak dimuat penuh ke memori.
  $full = (Resolve-Path $File).Path
  cmd /c "`"$mysql`" --host=$DbHost --port=$DbPort --user=$DbUser --default-character-set=utf8mb4 $TargetDb < `"$full`""
  if ($LASTEXITCODE -ne 0) { throw 'Restore gagal.' }

  $tables = Invoke-Sql "SELECT table_name FROM information_schema.tables WHERE table_schema='$SourceDb' AND table_type='BASE TABLE' ORDER BY table_name" $null
  $report = foreach ($t in $tables) {
    $src = [int64](Invoke-Sql "SELECT COUNT(*) FROM ``$t``" $SourceDb)
    $dst = [int64](Invoke-Sql "SELECT COUNT(*) FROM ``$t``" $TargetDb)
    # Pulih < Sumber berarti baris baru masuk setelah backup (wajar bila collector aktif).
    # Pulih > Sumber tidak mungkin terjadi pada pemulihan yang benar, jadi ditandai BEDA.
    $status = if ($src -eq $dst) { 'Cocok' } elseif ($dst -lt $src) { 'Cocok (sumber bertambah ' + ($src - $dst) + ')' } else { 'BEDA' }
    [pscustomobject]@{ Tabel = $t; Sumber = $src; Pulih = $dst; Status = $status }
  }
  $report | Format-Table -AutoSize | Out-String | Write-Output
  Write-Output "Catatan: pembanding adalah isi database $SourceDb saat ini. Untuk bukti yang ketat, hentikan backend dan collector sebelum backup."
  if ($report | Where-Object Status -eq 'BEDA') { Write-Warning 'Ada tabel dengan baris pulih lebih banyak daripada sumber.'; $global:LASTEXITCODE = 1 } else { Write-Output 'Semua tabel cocok.' }
} finally {
  if (-not $KeepTarget -and $TargetDb -ne $SourceDb) { try { Invoke-Sql "DROP DATABASE IF EXISTS ``$TargetDb``" $null | Out-Null } catch { } }
  Remove-Item Env:MYSQL_PWD -ErrorAction SilentlyContinue
}
