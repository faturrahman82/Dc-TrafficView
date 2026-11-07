# Panduan Penyelesaian Manual (VM Linux)

Langkah di bawah memerlukan akses langsung ke VM Debian, Ubuntu Web, dan Ubuntu Database, sehingga tidak dapat dijalankan dari repository ini. Selesaikan berurutan, lalu catat hasilnya di [CHECKLIST_UAT_WBS.md](CHECKLIST_UAT_WBS.md). Jangan menuliskan token ke dokumen atau tangkapan layar.

Ganti `<user>` dengan nama pengguna Linux di VM dan `<ip-vm>` dengan alamat VM (contoh Ubuntu Web `192.168.56.103`, atau Debian lewat `-p 2222 <user>@127.0.0.1`). Pastikan backend di laptop sedang berjalan.

## 1. Salin collector terbaru ke VM

Jalankan dari PowerShell di root repository (laptop):

```powershell
scp -P 2222 collector/collector.py collector/security.py collector/requirements.txt <user>@127.0.0.1:~/collector/
```

Untuk VM Ubuntu gunakan `scp collector/collector.py collector/security.py collector/requirements.txt <user>@<ip-vm>:~/collector/`. Langkah ini wajib untuk Debian agar RX/TX terkirim, dan agar semua VM memakai validasi SOURCE_ID terbaru.

## 2. Atur interval 1 detik (K3)

Di VM, ubah `~/collector/.env`:

```bash
sed -i 's/^INTERVAL_SECONDS=.*/INTERVAL_SECONDS=1/' ~/collector/.env
grep -E '^(BACKEND_URL|SOURCE_ID|INTERVAL_SECONDS|DISK_PATH)=' ~/collector/.env
```

Perintah `grep` sengaja tidak menampilkan `AGENT_TOKEN`.

## 3. Jalankan collector sebagai service systemd

Agar collector hidup kembali setelah VM reboot atau sesi SSH ditutup. Buat file unit:

```bash
sudo tee /etc/systemd/system/dctv-collector.service > /dev/null <<'EOF'
[Unit]
Description=DC-TrafficView collector
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=<user>
WorkingDirectory=/home/<user>/collector
ExecStart=/home/<user>/collector/.venv/bin/python collector.py
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF
```

Aktifkan dan periksa:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now dctv-collector
systemctl status dctv-collector --no-pager
journalctl -u dctv-collector -n 20 --no-pager
```

Hentikan dulu collector manual yang masih berjalan (`pkill -f collector.py`) sebelum mengaktifkan service, supaya tidak ada dua pengirim untuk satu sumber.

## 4. Verifikasi dari laptop

Setelah login dashboard, buka **Resources** dan pastikan ketiga VM berstatus Aktif dan Debian menampilkan RX/TX. Hitung sampel per menit langsung dari MySQL (PowerShell, kredensial Laragon bawaan):

```powershell
$mysql = (Get-ChildItem "D:\laragon\bin\mysql" -Recurse -Filter mysql.exe | Select-Object -First 1).FullName
& $mysql -uroot dctrafficview -e "SELECT source_id, COUNT(*) AS sampel_60_detik FROM metric_samples WHERE sampled_at >= UTC_TIMESTAMP() - INTERVAL 60 SECOND GROUP BY source_id;"
```

Ubah `D:\laragon` jika Laragon dipasang di folder lain. Nilai mendekati 60 per sumber berarti interval 1 detik tercapai.

## 5. Sesi 30 menit untuk bukti K3

Biarkan semua collector berjalan 30 menit tanpa gangguan, lalu hitung per sumber sampel tepat waktu (`received_at - sampled_at <= 3 detik`) dari rentang waktu sesi. Minimal 1.710 dari 1.800 sampel terjadwal. Catat hasil, waktu mulai/selesai UTC, dan log `journalctl` di checklist K3.

## 6. Uji putus-pulih (K4)

```bash
sudo systemctl stop dctv-collector
```

Amati di dashboard: sampel berumur lebih dari 5 detik berstatus Terlambat, lebih dari 30 detik Terputus dan membuka alert. Lalu `sudo systemctl start dctv-collector` dan pastikan status pulih. Catat waktu stop, perubahan status, dan pulih di checklist K4.

## 7. Mendaftarkan VM baru

Tambah sumber dari **Konfigurasi > Sumber > Tambah sumber**, salin token yang tampil sekali ke `~/collector/.env` (`SOURCE_ID` dan `AGENT_TOKEN`), lalu ulangi langkah 1–3. Tidak perlu mengedit kode atau `be/.env`.

## 8. Backup dan restore MySQL (WBS 5.5–5.6)

Skrip ada di folder `scripts/`. Hasil backup berisi data metrik dan hash password pengguna; simpan di tempat aman dan jangan di-commit (folder `backups/` sudah diabaikan git).

Laptop Windows (PowerShell, di root repository):

```powershell
powershell -ExecutionPolicy Bypass -File scripts\backup-mysql.ps1
powershell -ExecutionPolicy Bypass -File scripts\restore-mysql.ps1 -File backups\<berkas>.sql
```

Restore memulihkan ke database uji `dctrafficview_restore_test`, membandingkan jumlah baris tiap tabel, lalu menghapus database uji itu. Memulihkan ke database proyek memerlukan `-TargetDb dctrafficview -Force`. Untuk bukti yang ketat, hentikan backend dan collector sebelum backup, karena baris yang masuk setelah backup membuat jumlah sumber lebih besar dari jumlah pulih.

VPS Linux: salin `scripts/backup-mysql.sh`, beri izin eksekusi (`chmod +x`), lalu jadwalkan dengan cron, contoh harian pukul 02:00:

```bash
0 2 * * * DB_PASSWORD='<password-db>' /home/<user>/dc-trafficview/scripts/backup-mysql.sh >> /var/log/dctv-backup.log 2>&1
```

Skrip Linux memampatkan hasil menjadi `.sql.gz` dan menghapus backup yang lebih lama dari 14 hari (ubah dengan `KEEP_DAYS`). Uji restore di VPS sekali sebelum mengandalkannya, lalu catat tanggal dan hasilnya sebagai bukti.
