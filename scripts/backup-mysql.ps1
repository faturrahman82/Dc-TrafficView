<#
.SYNOPSIS
  Backup database DC-TrafficView ke satu berkas .sql (mysqldump).
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\backup-mysql.ps1
  powershell -ExecutionPolicy Bypass -File scripts\backup-mysql.ps1 -KeepDays 14
.NOTES
  Password dibaca dari variabel lingkungan DB_PASSWORD (kosong untuk Laragon bawaan).
  Berkas hasil berisi data metrik dan hash password pengguna: simpan di tempat aman, jangan commit.
#>
param(
  [string]$DbName = 'dctrafficview',
  [string]$DbHost = '127.0.0.1',
  [int]$DbPort = 3306,
  [string]$DbUser = 'root',
  [string]$OutDir = (Join-Path $PSScriptRoot '..\backups'),
  [int]$KeepDays = 0,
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

$dump = Find-MysqlTool 'mysqldump'
New-Item -ItemType Directory -Force $OutDir | Out-Null
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$file = Join-Path (Resolve-Path $OutDir) "$DbName-$stamp.sql"

$env:MYSQL_PWD = $env:DB_PASSWORD
try {
  & $dump "--host=$DbHost" "--port=$DbPort" "--user=$DbUser" --single-transaction --routines --no-tablespaces --default-character-set=utf8mb4 "--result-file=$file" $DbName
  if ($LASTEXITCODE -ne 0) { throw "mysqldump gagal (kode $LASTEXITCODE)." }
} finally { Remove-Item Env:MYSQL_PWD -ErrorAction SilentlyContinue }

$size = (Get-Item $file).Length
if ($size -lt 1024) { throw "Hasil backup terlalu kecil ($size byte); periksa koneksi dan nama database." }
if (-not (Select-String -Path $file -Pattern 'Dump completed' -Quiet)) { throw 'Backup tidak lengkap: penanda "Dump completed" tidak ditemukan.' }

if ($KeepDays -gt 0) {
  Get-ChildItem $OutDir -Filter "$DbName-*.sql" | Where-Object LastWriteTime -lt (Get-Date).AddDays(-$KeepDays) | Remove-Item
}
Write-Output ("Backup selesai: {0} ({1:N1} KB)" -f $file, ($size / 1KB))
