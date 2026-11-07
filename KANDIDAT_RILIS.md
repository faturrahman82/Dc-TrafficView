# Kandidat Teknis DC-TrafficView

**Label:** technical RC 4, 7 November 2026  
**Keputusan rilis:** kode dan dokumentasi selesai secara teknis dan sudah dibuktikan pada tiga VM Linux; penandatanganan UAT K1–K4 tetap dilakukan kelompok.

Berkas: `release/DC-TrafficView-technical-rc4-2026-11-07.zip`. Snapshot source dibuat setelah backend unit/integrasi, collector, frontend, dan build lulus. Paket tidak membawa `.env`, `node_modules`, `.venv`, log, cadangan database, atau kredensial. Gunakan `.env.example` sebagai template dan masukkan secret lokal secara terpisah.

## Pemeriksaan yang lulus (6–7 November 2026)

- Backend unit: 39/39 (termasuk ambang status per sumber, durasi alert, notifikasi webhook, dan ekspor Excel).
- Backend integrasi MySQL: 4/4 alur (login/riwayat/Socket.IO/retensi; penyatuan 8 sumber; ambang status, registrasi sumber, log aktivitas, dan batas peran; alert dengan syarat durasi).
- Frontend: 26 tes pada 12 berkas; build produksi berhasil.
- Collector: 13/13.
- Ekspor laporan Excel (.xlsx) berformat dan skrip backup/restore MySQL (`scripts/`); backup-restore diuji pada database sementara dan jumlah baris tiap tabel cocok. Uji di VPS belum dilakukan.
- Migrasi pada database proyek `dctrafficview` berjalan: tabel `status_thresholds`, `agent_sources`, `audit_log` dibuat; delapan sumber lama tetap ada.

## Bukti pengujian pada VM (7 November 2026)

Rincian dan tabel waktu ada di [DOKUMENTASI.md](DOKUMENTASI.md), bagian "Pembaruan 7 November 2026".

- **K3:** sesi 30 menit, interval 1 detik, tiga VM; 1.810 sampai 1.825 sampel per VM (99,0% sampai 99,8% dari yang diharapkan), RX/TX terisi, tanpa jeda di atas 30 detik.
- **Service systemd:** `dctv-collector` (`Restart=always`) aktif di Debian, Ubuntu Web, dan Ubuntu Database; collector hidup sendiri setelah reboot VM.
- **K4:** uji hentikan lalu nyalakan collector pada ketiga VM; alert sumber terputus terbuka sekitar 30 detik setelah sampel terakhir dan tertutup otomatis saat data masuk lagi. Tangkapan layar status Terlambat dan pemulihan ada; status Terputus belum difoto.
- **Alert berkedip:** syarat durasi 10 detik (`ALERT_SUSTAIN_SECONDS`) diverifikasi pada reboot Ubuntu Web: CPU melonjak hingga 93,5% tanpa satu pun event alert CPU.
- **Status Proxmox dan VPS HMPS bolak-balik:** ambang aktif per sumber (collector 5 detik, Proxmox 11 detik, VPS HMPS 21 detik) menghilangkan perubahan status pada data nyata (VPS HMPS aktif 48% menjadi 100%).

## Perubahan yang menutup penghambat sebelumnya

- **K4 selaras:** batas aktif default 5 detik (laporan proyek), terputus 30 detik; keduanya dapat diatur dari Konfigurasi tanpa edit kode. Untuk sumber yang diambil berkala lewat API, batas aktif menyesuaikan jedanya.
- **Registrasi sumber:** administrator menambah sumber dari Konfigurasi > Sumber; token agen dibuat otomatis, disimpan sebagai hash bcrypt, dan hanya tampil sekali. Collector menerima SOURCE_ID baru tanpa edit kode.
- **Notifikasi alert:** webhook opsional (`ALERT_WEBHOOK_URL`) untuk alert baru dan alert kritis.
- **Log aktivitas:** perubahan pengguna, ambang, rack, sumber, dan pemeriksaan integrasi tercatat dan tampil untuk administrator.
- **Operasional lokal:** `scripts/start-local.ps1` dan `scripts/stop-local.ps1` menjalankan backend dan collector laptop tanpa jendela dengan log di `logs/`; `scripts/install-collector-service.ps1` memasang collector sebagai service di VM.
- **Sumber pinjaman:** Proxmox (server pribadi teman di laptop yang menyala 24 jam) dan VPS HMPS (disewa teman di Hostdata) dipinjam dan hanya dibaca lewat API read-only. Pemasangan aplikasi, HTTPS, dan backup di server itu belum dikerjakan dan memerlukan akses SSH dari pemiliknya.

## Langkah yang tersisa

- Uji putus-pulih Terputus pada dashboard (tangkapan layar), serta UAT K1–K4 dan tanda tangan di [CHECKLIST_UAT_WBS.md](CHECKLIST_UAT_WBS.md). Hasil otomatis bukan persetujuan pengguna.
- Deployment aplikasi ke server publik (baris 5.4–5.7 di WBS): perlu akses SSH dari pemilik VPS atau VPS milik kelompok.
- Tinjauan konfigurasi SSH efektif (butuh hak root) dan pemeriksaan visual manual oleh kelompok.
- Collector laptop dan backend di laptop tidak hidup otomatis setelah laptop dinyalakan ulang; jalankan `scripts/start-local.ps1`.

Ikuti [PANDUAN_MENJALANKAN.md](PANDUAN_MENJALANKAN.md) dan tinjau [LAPORAN_VERIFIKASI_WBS_2026-11-05.md](LAPORAN_VERIFIKASI_WBS_2026-11-05.md) sebelum mengubah angka realisasi pada spreadsheet.
