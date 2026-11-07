# Dokumentasi Implementasi DC-TrafficView

Dokumentasi diperbarui: 5 November 2026. Catatan lama tetap diberi tanggal; hasil integrasi Proxmox dan pemeriksaan terbaru dicatat tersendiri di bagian verifikasi.

## Ringkasan

Dashboard memantau empat sumber sebagai rack logis terpisah: Laptop Windows, VM Debian, Ubuntu Server Web, dan Ubuntu Server Database. Jumlah rack di halaman Rack & Keamanan mengikuti jumlah sumber yang dikembalikan API. Label serta lokasi rack adalah metadata logis; visual rack bukan denah fisik.

CPU, RAM, disk, serta trafik jaringan masuk/keluar (RX/TX) aktual dikirim dari setiap collector dalam Mbps. Suhu prosesor opsional hanya dikirim dari Laptop Windows bila LibreHardwareMonitor menyediakan sensor. Collector laptop Windows berjalan tiap 1 detik; collector VM Linux berjalan sesuai interval pada `.env` (Ubuntu 5 detik; Debian konfigurasi lama 5 detik). Snapshot pemeriksaan keamanan read-only dikirim tiap 60 detik. Nilai hilang tidak diganti dengan angka simulasi.

Pada pemeriksaan langsung setelah implementasi, backend dan MySQL Laragon merespons sehat. Pemeriksaan health dan overview awal menunjukkan collector laptop Windows, Ubuntu Server Web, dan Ubuntu Server Database mengirim sampel aktual; VM Debian berstatus terputus dengan sampel terakhir bertanggal 1 November 2026 UTC.

Lapisan NMS-lite menyajikan Ringkasan, inventaris sumber, Resources, Alerts, Events, dan Laporan menggunakan telemetri yang sama. Suhu prosesor laptop dapat ditambahkan melalui LibreHardwareMonitor; suhu VM, kipas RPM, port jaringan, dan topologi tidak dikumpulkan.

## Arsitektur

Laptop Windows:
- MySQL Laragon lokal menyimpan data proyek pada basis data dctrafficview.
- Backend Express dan Socket.IO berjalan di port 3000.
- Frontend React/Vite berjalan di port 5173.
- Collector Windows dan Linux mengirim sampel CPU/RAM/disk/RX/TX ke POST /api/metrics.
- Secara opsional, collector Windows membaca sensor suhu prosesor laptop dari endpoint lokal LibreHardwareMonitor `http://127.0.0.1:8085/data.json`. Suhu menjadi null jika endpoint/sensor tidak tersedia; suhu VM dan RPM kipas tidak diklaim.

Dua VM Ubuntu:
- Adapter NAT menyediakan jalur VM ke host melalui 10.0.2.2:3000.
- Adapter Host-only menyediakan jaringan privat antarmesin; Ubuntu Web menggunakan 192.168.56.103 dan Ubuntu Database menggunakan 192.168.56.104.
- Setiap collector mengirim data ke backend Windows melalui HTTP. Token menentukan sumber; payload collector tidak dapat memilih source ID secara bebas.
- Socket.IO mengirim pembaruan metrik dan keamanan ke halaman dashboard yang sudah login.
- Port MySQL pada VM teman tidak digunakan oleh backend DC-TrafficView. Basis data db_datacenter dan tabel tbl_traffic tetap terpisah dan tidak diubah.

Diagram aliran:
Laptop/VM collector → HTTP API pada backend Windows → MySQL Laragon
Backend Windows → Socket.IO → halaman React

Frontend menggunakan TanStack Query untuk cache dan sinkronisasi permintaan REST seperti ringkasan, ambang, rack, event, serta riwayat grafik/laporan. Permintaan yang gagal sementara dicoba ulang terbatas; kesalahan autentikasi/izin tidak diulang. Socket.IO memperbarui cache Query saat metrik, status, alert, event, atau keamanan berubah. Mutasi pengaturan/rack memakai mutation Query. Unduhan CSV tetap menggunakan fetch langsung karena responsnya file. TanStack Query berada di browser dan tidak menggantikan collector yang mengirim metrik ke backend.

Port SSH hanya untuk administrasi VM. Port backend 3000 dari subnet NAT 10.0.2.0/24 diizinkan oleh aturan Windows Firewall yang sebelumnya dibuat. Koneksi dari kedua VM ke health endpoint backend berhasil diuji. Aplikasi belum memakai TLS dan tidak ditujukan untuk akses internet publik.

## Sumber dan metrik

| ID sumber | Perangkat | OS yang dilaporkan | Interval | Metrik |
|---|---|---|---:|---|
| windows-laptop | Laptop Windows | Windows 11 | 1 detik | CPU, RAM, disk C:, RX/TX jaringan |
| debian-vm | VM Debian | Debian GNU/Linux | 1 detik (diubah 7 November 2026) | CPU, RAM, disk /, RX/TX jaringan |
| ubuntu-web | server-web | Ubuntu 22.04.5 LTS | 1 detik (diubah 7 November 2026) | CPU, RAM, disk /, RX/TX jaringan |
| ubuntu-db | server-db-baru | Ubuntu 22.04.5 LTS | 1 detik (diubah 7 November 2026) | CPU, RAM, disk /, RX/TX jaringan |

Tiga sumber lain bukan milik kelompok dan hanya dibaca lewat API read-only; semuanya dipinjam dari teman kelompok:

| ID sumber | Perangkat | Pemilik dan lokasi | Jeda data |
|---|---|---|---:|
| proxmox-home, proxmox-lxc-101, proxmox-lxc-103 | host Proxmox VE dan dua container | server pribadi teman, berjalan di laptop yang menyala 24 jam | sekitar 5 detik |
| hmps-vps | VPS HMPS (himatif-encoder.com) | VPS milik teman, disewa di Hostdata | sekitar 10 detik |

Ketersediaan data kedua sumber itu bergantung pada pemiliknya: bila laptop atau VPS teman mati atau jaringannya putus, sumbernya berstatus Terputus tanpa menandakan kerusakan pada aplikasi ini. Kelompok tidak memegang akses SSH ke keduanya.

Suhu prosesor bersifat opsional dan hanya berlaku untuk `windows-laptop` saat LibreHardwareMonitor aktif. VM dan riwayat sebelum suhu diaktifkan tidak memiliki nilai suhu.

Collector menjumlahkan counter byte semua interface aktif non-loopback dan melaporkan nama interface. Nilai adalah laju dari selisih byte antarsampel, bukan byte kumulatif sejak boot. Sampel awal, pergantian interface, dan reset counter menghasilkan data kosong sampai pengukuran dapat dihitung. Pada VM, interface NAT dan Host-only sama-sama dapat masuk agregat; ini adalah total interface aktif yang terlihat guest.

Nama distro Linux diambil dari informasi OS (PRETTY_NAME); versi kernel tetap ditampilkan sebagai versi sumber. Kapasitas RAM dan disk berasal dari psutil dan disimpan dalam byte. Persentase dihitung dari kapasitas aktual.

## Rack dan pemeriksaan keamanan

Halaman Rack & Keamanan:
- Menampilkan satu rack logis untuk setiap sumber yang terdaftar, hostname, OS/kernel, status sumber, dan filesystem yang dikoleksi.
- Administrator dapat menyimpan label rack dan lokasi logis melalui PUT /api/racks/:sourceId.
- Menampilkan snapshot keamanan terbaru yang disimpan di MySQL dan pembaruan terbaru melalui Socket.IO.
- Snapshot yang belum ada atau sudah lewat tiga menit ditandai sesuai keadaan. Belum diketahui tidak berarti aman.

Collector membaca status layanan firewall, akses jarak jauh SSH/RDP, dan proteksi endpoint. Pada Linux, collector juga mencoba membaca konfigurasi login root dan autentikasi password SSH. Pemeriksaan berjalan tanpa hak root; konfigurasi SSH dapat berstatus belum diketahui bila OS membatasi pembacaan kunci host. Status ini bukan audit menyeluruh, bukan pemeriksaan kerentanan, dan tidak menjamin host aman.

Temuan snapshot aktual Ubuntu saat verifikasi: UFW dan AppArmor aktif; SSH aktif. Status efektif login root dan autentikasi password SSH belum diketahui oleh collector tanpa hak root. Jangan menyimpulkan keamanan penuh dari indikator ini.

## Penyimpanan

- monitored_sources: identitas sumber, nama tampilan, OS, hostname, disk, dan waktu sampel terbaru. Empat sumber awal dibuat pada inisialisasi schema.
- metric_samples: waktu sampel/penerimaan, CPU, byte RAM/disk, RX/TX nullable, daftar interface, serta suhu prosesor dan nama sensor nullable.
- security_snapshots: pemeriksaan per sumber dan waktu.
- rack_metadata: label serta lokasi rack logis per sumber.
- users: akun dashboard dengan password bcrypt.
- metric_thresholds: ambang CPU, RAM, dan disk.
- alert_states: status alert aktif/pulih terkini per sumber dan jenis ambang.
- alert_events: histori perubahan alert (dibuka, tingkat berubah, pulih), dengan waktu dan nilai aktual.
- sessions: sesi login Express yang disimpan melalui MySQL.

Database proyek adalah dctrafficview pada MySQL Laragon lokal. Konfigurasi kredensial berada di be/.env dan tidak dicatat dalam dokumentasi ini. Retensi metrik dan snapshot keamanan adalah 30 hari; pembersihan berjalan saat backend mulai dan setiap 24 jam. Migrasi kolom jaringan dan suhu memeriksa kolom yang telah ada sebelum menambahkan kolom baru.

## Endpoint dan event

Endpoint dashboard membutuhkan sesi login kecuali health dan login. Endpoint collector membutuhkan token bearer.

| Endpoint/event | Kegunaan |
|---|---|
| GET /api/health | Memeriksa backend dan database |
| POST /api/auth/login | Membuat sesi pengguna |
| GET /api/sources | Mengambil sumber dan metrik terbaru |
| GET /api/proxmox | Mengambil ringkasan node, VM/LXC, dan storage Proxmox (sesi dashboard; hanya server-side GET) |
| GET /api/overview | Sumber, jumlah per status, dan alert aktif untuk Ringkasan |
| GET /api/alerts | Alert aktif untuk halaman Alerts |
| GET /api/events?limit=100&from=<ISO>&to=<ISO> | Histori perubahan alert; limit maksimal 500 dan rentang maksimal 30 hari |
| GET /api/reports/metrics.csv?from=<ISO>&to=<ISO>&sourceIds=<id,id> | CSV untuk satu sampai empat sumber dan rentang maksimal 30 hari |
| GET /api/sources/:id/history | Mengambil riwayat maksimum 30 hari termasuk suhu nullable; bucket kosong bernilai null |
| POST /api/metrics | Menyimpan sampel metrik collector |
| POST /api/security | Menyimpan snapshot pemeriksaan keamanan collector |
| GET /api/racks | Mengambil rack, OS, dan snapshot keamanan terbaru |
| PUT /api/racks/:sourceId | Memperbarui nama/lokasi rack untuk Administrator |
| GET/PUT /api/settings/thresholds | Membaca atau mengubah ambang warning/critical CPU, RAM, dan disk |
| metrics:update | Menyiarkan metrik terbaru |
| source:status | Menyiarkan status sumber |
| security:update | Menyiarkan snapshot keamanan terbaru |
| alert:update | Menyiarkan perubahan alert setelah tersimpan di MySQL |
| event:new | Menyiarkan event alert setelah tersimpan di MySQL |

Semua endpoint dashboard memerlukan sesi login. CSV mempertahankan bucket tanpa pengukuran sebagai sel kosong dan melindungi nilai yang dapat dibaca spreadsheet sebagai formula. Alert CPU/RAM/disk mengikuti ambang tersimpan. Sumber menjadi terputus setelah 30 detik tanpa sampel; sumber yang belum pernah mengirim tetap menunggu dan tidak membuka alert offline.

Halaman operasional mencakup Ringkasan status, inventaris dengan filter OS/status, Resources per sumber, Alerts, Events, dan Laporan. RX/TX tersedia untuk collector yang mengirimkannya. Suhu prosesor hanya ditampilkan pada Laptop Windows ketika LibreHardwareMonitor dan sensor suhu tersedia; sumber Linux, kipas RPM, serta statistik port tetap belum tersedia. Nilai yang tidak dikirim tidak diganti dengan angka perkiraan.

## Integrasi Proxmox VE read-only

Halaman `/proxmox` meminta `GET /api/proxmox` setelah login. Backend memakai token Proxmox yang berada hanya di `be/.env`, dan meneruskan permintaan HTTPS GET ke `/api2/json/cluster/resources` serta `/api2/json/nodes/{node}/status`. Token tidak dikirim ke frontend. Token yang digunakan dibatasi ke hak `PVEAuditor`; tidak ada operasi tulis/aksi dan backend menolak URL selain HTTPS tanpa path tambahan.

Halaman menampilkan penggunaan CPU/memori/root filesystem/swap, load average, uptime, versi/kernel node, daftar VM/LXC, dan kapasitas storage yang benar-benar dilaporkan API. RX/TX guest merupakan laju Mbps dari selisih counter kumulatif API; sampel pertama dan counter reset ditandai belum tersedia. Data Proxmox dipoll setiap 5 detik dan belum disimpan ke MySQL proyek atau digabungkan dengan riwayat collector laptop/VM.

Konfigurasi lokal backend memakai `PVE_API_BASE_URL`, `PVE_NODE_NAME`, `PVE_TOKEN_ID`, dan `PVE_TOKEN_SECRET`. Nilai secret tidak dicatat dalam dokumentasi. Jika secret token yang pernah ditempel ke percakapan masih berlaku, cabut dan buat token baru di Proxmox sebelum pemakaian lanjutan.

Verifikasi API langsung pada 5 November 2026: endpoint cluster resources, status node, status LXC 101/102/103, serta storage `local` dan `local-lvm` merespons. Node `home` menampilkan tiga container LXC; statusnya mencakup `ubuntu-server` dan `hermes-agent` berjalan serta `cloud-drive` berhenti. Tes otomatis backend memverifikasi pemetaan, autentikasi sesi, penggunaan GET saja, HTTPS wajib, penanganan kesalahan aman, dan perhitungan RX/TX berbasis delta. Tes halaman frontend memverifikasi kartu node/guest/storage dan placeholder saat counter belum tersedia.

## Menjalankan

Panduan operasional lengkap ada pada PANDUAN_MENJALANKAN.md; ringkasan berikut menunjukkan proses yang perlu tetap berjalan:
1. MySQL Laragon aktif.
2. Backend dari folder be, dengan npm run dev.
3. Frontend dari folder fe, dengan npm run dev.
4. Collector Windows dari root repo: collector/.venv/Scripts/python.exe collector/collector.py.
5. Collector setiap VM dari ~/collector: .venv/bin/python collector.py.

File be/.env memuat secret sesi, password admin, dan empat token agen. File collector/.env pada laptop dan ~/collector/.env pada setiap VM hanya memuat konfigurasi dan token sumber masing-masing. Jangan commit atau membagikan isi file tersebut.

Ubuntu Web dan Ubuntu Database menggunakan BACKEND_URL=http://10.0.2.2:3000, SOURCE_ID masing-masing ubuntu-web dan ubuntu-db, INTERVAL_SECONDS=5, serta DISK_PATH=/. Keduanya memerlukan Adapter NAT untuk jalur ke host dan Host-only untuk akses administrasi/jaringan privat.

## Hasil verifikasi aktual

Catatan pengujian 3–4 November di bawah dipertahankan sebagai riwayat. Verifikasi terbaru pada 5 November juga mencakup integrasi TanStack Query, sensor suhu LibreHardwareMonitor, dan Proxmox VE read-only.

Pengujian otomatis pada 3–4 November 2026 (frontend/build dijalankan ulang pada 4 November):
- Backend unit: 13 tes lulus, meliputi validasi sampel, status, lifecycle alert, dan CSV.
- Backend integrasi MySQL: 1 alur lulus, mencakup login, autentikasi agen, sampel, riwayat, alert/event dan Socket.IO, CSV, rack, keamanan, validasi, serta retensi metrik/snapshot/event.
- Frontend: 20 tes lulus pada 11 berkas, mencakup login, overview, sumber/filter, Resources, alert/event, laporan/celah data/CSV, dan rack/keamanan.
- Collector Python: 12 tes lulus.
- Build frontend Vite: lulus (2.419 modul diproses).

Perintah yang dijalankan: `npm test` dan `npm run test:integration` pada `be`; `npm test -- --reporter=dot --silent` dan `npm run build` pada `fe`; serta `collector\.venv\Scripts\python.exe -m unittest discover -s collector/tests -p 'test*.py'`.

Tes integrasi menggunakan basis data sementara `dctv_it_*` dan menghapusnya setelah selesai. Pada uji langsung, collector `ubuntu-web` dan `ubuntu-db` masing-masing dihentikan lebih dari 30 detik. API mengubah status ke terputus dan menyimpan event `source_offline` dibuka; setelah collector dimulai ulang, status kembali terbaru dan event pulih tersimpan. Setelah sesi SSH ditutup, kedua collector tetap mengirim. Pemeriksaan API terakhir menunjukkan laptop Windows dan kedua Ubuntu aktif, sedangkan Debian terputus. Laptop Windows tetap aktif selama uji; Debian memang tidak dijalankan, jadi keduanya tidak diuji putus-pulih secara manual.

Catatan pengujian operasional sebelumnya (3 November 2026):
- GET /api/health memberikan status ok dan database ok.
- Login backend berhasil dan GET /api/racks mengembalikan empat rack.
- API sumber menampilkan Windows, Ubuntu Web, dan Ubuntu Database sebagai terbaru. Debian berstatus terputus karena collectornya tidak dijalankan.
- Log laptop menunjukkan sampel tersimpan tiap detik dan daftar interface Ethernet serta Wi-Fi.
- Kedua Ubuntu mengirim sampel tiap lima detik dan snapshot keamanan yang tersimpan di MySQL.
- OS yang diterima dari kedua Ubuntu tampil sebagai Ubuntu 22.04.5 LTS.
- Backend dimulai ulang; schema berhasil dibuka kembali dari Laragon dan sampel/rack tetap tersimpan. Collector kembali mengirim setelah backend hidup.
- Endpoint halaman frontend /rack memberikan HTTP 200.

Tes integrasi memakai database sementara bernama dctv_it_* dan menghapus database tes setelah selesai. Database itu terpisah dari db_datacenter milik proyek teman.

Snapshot verifikasi awal pada 5 November 2026 (sebelum collector Debian dan Ubuntu Web dijalankan kembali):
- `GET /api/health` mengembalikan `status: ok` dan `database: ok`; backend dijalankan dengan `npm start`, frontend Vite berjalan pada port 5173, dan MySQL Laragon tetap di database proyek `dctrafficview`.
- Regresi penuh: backend 13/13 unit test, backend integrasi MySQL 1/1, frontend 20/20 pada 11 berkas, collector 12/12, dan build Vite lulus (2.465 modul diproses).
- Pengujian API baca-saja: 10 permintaan `/api/overview` berurutan semuanya HTTP 200 (p50 67.8 ms, p95 77.5 ms). Uji 25 permintaan pada concurrency 5 setelah memakai `npm start` semuanya HTTP 200 (p50 222.6 ms, p95 272.2 ms, maksimum 276.7 ms). Uji concurrency pertama saat backend `node --watch` sedang restart mendapat satu koneksi reset; pengulangan berurutan dan concurrency setelah memakai `npm start` lulus.
- Sampel langsung terakhir pada saat verifikasi: Laptop Windows dan `ubuntu-db` berstatus terbaru; Debian dan `ubuntu-web` terputus karena collectornya tidak berjalan. Laptop mengirim CPU/RAM/disk, RX/TX dan suhu 92 °C dari sensor `CPU Package`. `ubuntu-db` mengirim CPU/RAM/disk dan RX/TX melalui interface `enp0s3` dan `enp0s8`.
- Riwayat 10 menit `ubuntu-db` berisi 121 bucket; 108 bucket berisi RX/TX dan 109 bucket berisi metrik. Bucket tanpa sampel dibiarkan kosong. Tes integrasi juga memeriksa riwayat, Socket.IO, CSV dan retensi.
- Pemeriksaan langsung API laporan terautentikasi untuk 5 menit dan sumber `windows-laptop,ubuntu-db` berhasil (HTTP 200, `text/csv`). Ekspor menghasilkan 122 baris titik; 121 berisi RX/TX dan 1 baris tetap kosong sebagai celah data.
- Collector `ubuntu-db` dihentikan sekitar tiga menit lalu dijalankan kembali. Database mencatat event `source_offline` dibuka pada 02:47:51 UTC dan pulih pada 02:50:19 UTC; sumber kembali berstatus terbaru. Pengujian ini menghasilkan celah riwayat yang nyata, bukan nilai pengganti.
- Tiga VM terdaftar berhasil dinyalakan. SSH `server-web` pada `192.168.56.103:22` tetap timeout; login Debian melalui SSH forwarding port 2222 memerlukan kata sandi/interaksi yang tidak tersedia pada sesi ini. Karena itu collector server-web dan Debian tidak dapat diuji ulang dalam sesi ini.
- Pada snapshot awal, halaman lokal belum diperiksa secara visual. Pemeriksaan browser terbaru untuk integrasi Proxmox dicatat setelah snapshot ini.

Pembaruan verifikasi langsung pada 5 November 2026, setelah seluruh collector dinyalakan:
- Login dashboard dan `GET /api/overview` berhasil. Snapshot pukul 07:35 UTC menunjukkan 4 sumber terdaftar, 4 terbaru, 0 terlambat, 0 terputus, 0 menunggu, dan 0 alert aktif.
- API riwayat 5 menit memberikan HTTP 200 untuk keempat sumber. Debian, Ubuntu Database, Ubuntu Web, dan Windows semuanya memiliki sampel CPU/RAM/disk pada riwayat tersebut. Status terakhir tiap sumber adalah `terbaru`.

- RX/TX Linux aktual ditemukan pada `ubuntu-db` (59 titik) dan `ubuntu-web` (62 titik); RX/TX laptop Windows tersedia (62 titik). Debian memiliki 0 titik RX/TX dalam rentang 5 menit tersebut. Artinya metrik CPU/RAM/disk Debian aktif, tetapi collector Debian yang berjalan belum mengirim field trafik.
- Suhu laptop dari LibreHardwareMonitor ada pada 62 titik riwayat. Suhu Ubuntu dan Debian tidak dikumpulkan.
- Ekspor laporan empat sumber selama 5 menit berhasil dengan HTTP 200 dan `text/csv; charset=utf-8`, berisi 248 baris data (249 termasuk header), mencakup seluruh ID sumber, serta mempertahankan field kosong saat data tidak tersedia.
- Regresi yang dijalankan ulang: backend unit 13/13 lulus; backend integrasi MySQL 1/1 lulus; frontend 20/20 pada 11 berkas lulus; collector Python 12/12 lulus; build Vite lulus dengan 2.465 modul.
- Pemeriksaan interval dan keterlambatan sampel dari MySQL selama 5 menit: Windows 290 sampel (rata-rata 1.025 ms, maksimum 2.905 ms); Debian 60 (rata-rata 5.000 ms); Ubuntu Web 60 (5.000 ms); Ubuntu Database 60 (5.000 ms). Semua sampel pada rentang tersebut diterima kurang dari 3 detik setelah waktu sampel. Pengukuran 5 menit ini belum memenuhi bukti K3 yang mensyaratkan 30 menit dan satu sampel per detik.
- Spesifikasi K4 pada laporan proyek meminta data berumur lebih dari 5 detik ditandai. Implementasi status saat ini memakai ambang aktif 15 detik, terlambat 15–30 detik, dan terputus setelah 30 detik. Perbedaan ini harus diputuskan bersama pemilik kriteria sebelum uji penerimaan akhir.
- Hasil uji beban API baca-saja yang telah dicatat sebelumnya tetap berlaku: 25/25 request overview berhasil pada concurrency 5 (p50 222,6 ms, p95 272,2 ms, maksimum 276,7 ms). Uji ini bukan uji beban produksi dan tidak mengukur kapasitas tinggi.
- Pemeriksaan visual manual di browser belum dilakukan. Tes komponen, API, ekspor, dan build bukan pengganti pemeriksaan visual oleh pengguna.
- Pemeriksaan API berikutnya pukul 07:56 UTC tetap menunjukkan 4/4 sumber terbaru. Aktivitas CPU laptop yang melampaui ambang menghasilkan event alert aktual; sistem merekam alert yang dibuka dan dipulihkan saat nilai turun. Pada pemeriksaan terakhir terdapat satu alert CPU Windows aktif. Ini perilaku alert yang diharapkan dan bukan data simulasi.

## Pembaruan 6 November 2026 — ambang status, registrasi sumber, notifikasi, dan log aktivitas

Bagian ini menggantikan catatan lama tentang ambang status 15/30 detik, whitelist empat sumber, dan ketiadaan notifikasi serta audit.

### Perubahan

- **Ambang status (K4):** batas aktif default 5 detik dan terputus 30 detik, sesuai laporan proyek. Nilai disimpan di tabel `status_thresholds` (satu baris) dan dibaca server dari cache memori yang diperbarui saat disimpan; frontend memakai nilai yang sama lewat `GET /api/settings/status-thresholds`. `PUT` (administrator) menerima milidetik dengan 1000 ≤ aktif < terputus ≤ 300000. Perubahan berlaku tanpa memulai ulang backend.
- **Registrasi sumber:** `POST /api/sources` (administrator) membuat sumber collector baru dan token `<id>.<rahasia>`. Hanya hash bcrypt rahasia yang disimpan di `agent_sources`; token tampil sekali pada respons. Validasi token collector memeriksa empat token `be/.env` lebih dulu, lalu mencari sumber dinamis berdasarkan awalan ID. `collector.py` menerima SOURCE_ID yang cocok pola `[a-z0-9-]{3,64}`.
- **Notifikasi alert:** `ALERT_WEBHOOK_URL` opsional (http/https). Setiap alert baru atau berstatus kritis dikirim sebagai POST JSON dengan batas waktu 5 detik; kegagalan dicatat dan tidak mengganggu penyimpanan sampel.
- **Log aktivitas:** tabel `audit_log` mencatat pelaku, aksi, target, dan detail untuk pengguna (buat/ubah/hapus), ambang metrik, ambang status, rack, sumber baru, dan pemeriksaan integrasi. Kata sandi tidak pernah dicatat, hanya penanda `passwordChanged`. `GET /api/audit-log` khusus administrator.
- **Penyimpanan baru:** `status_thresholds`, `agent_sources`, `audit_log`; dibuat otomatis oleh schema/migrasi saat backend mulai. Data lama tidak berubah.

### Verifikasi aktual (6 November 2026)

| Pemeriksaan | Hasil |
| --- | --- |
| Backend unit | 28 tes lulus |
| Integrasi MySQL | 3 alur lulus, termasuk alur baru: ambang status (default, ubah, tolak nilai buruk), registrasi sumber (token sekali tampil, hash bcrypt, duplikat 409, token salah 401, sampel diterima dengan token baru), log aktivitas, dan operator ditolak 403 |
| Frontend | 24 tes pada 12 berkas lulus; build produksi lulus |
| Collector Python | 13 tes lulus |
| Migrasi database proyek | Backend dijalankan terhadap `dctrafficview`: `status_thresholds` berisi 5000/30000, `audit_log` kosong, delapan sumber tetap terdaftar |

Pengujian integrasi memakai database sementara `dctv_*` yang dihapus setelah selesai. Webhook diuji dengan fungsi pengirim tiruan; pengiriman ke Slack/Discord sungguhan belum diuji karena memerlukan URL webhook milik kelompok. Tampilan Konfigurasi diuji lewat tes komponen, belum diperiksa manual di browser.

### Keputusan lingkup

- Pemantauan eksternal memakai VPS HMPS yang sudah terintegrasi. Pembelian VPS sendiri, HTTPS publik, backup terjadwal VPS, dan deployment publik tidak dikejar pada fase ini.
- Langkah yang memerlukan akses VM (interval 1 detik, update collector Debian untuk RX/TX, service systemd, sesi K3 30 menit) dijelaskan di [PANDUAN_PENYELESAIAN_MANUAL.md](PANDUAN_PENYELESAIAN_MANUAL.md). UAT formal K1–K4 tetap dijalankan dan ditandatangani kelompok.

## Pembaruan 7 November 2026 — collector VM sebagai service, sesi K3, dan perbaikan tampilan

### Perubahan

- **Collector Debian:** salinan collector di VM diperbarui sehingga RX/TX terkirim (interface `enp0s3`). Pengiriman berkas ke VM dilakukan lewat `scripts/deploy-collector-debian.ps1`, yang menjalankan pipa `tar | ssh` melalui `cmd.exe` karena PowerShell 5.1 merusak data biner pada pipa.
- **Service systemd untuk tiga VM:** `scripts/install-collector-service.ps1` (dijalankan di laptop dengan `-Target debian | ubuntu-web | ubuntu-db`) menyalin collector lalu menjalankan `scripts/vm-install-collector-service.sh` di VM. Skrip ini memasang unit `dctv-collector` dengan `Restart=always` dan `RestartSec=3`, mengatur `INTERVAL_SECONDS=1`, dan menghentikan collector manual agar tidak ada dua pengirim untuk satu sumber. Password SSH dan sudo diketik langsung oleh pelaksana; skrip tidak menyimpannya. Ketiga VM melaporkan service `enabled` dan `active`.
- **Ekspor dan cadangan:** laporan dapat diunduh sebagai Excel (`/api/reports/metrics.xlsx`) selain CSV; `scripts/backup-mysql.ps1`, `backup-mysql.sh`, dan `restore-mysql.ps1` membuat dan memulihkan cadangan MySQL dengan pemeriksaan jumlah baris.
- **Operasional lokal:** `scripts/start-local.ps1` dan `scripts/stop-local.ps1` menjalankan dan menghentikan backend, collector laptop, dan (opsional, `-Frontend`) Vite tanpa jendela, dengan log di `logs/`. Alasannya: pada 22:24 WIB collector laptop berhenti 136 detik karena jendela PowerShell-nya diklik sehingga masuk mode seleksi teks, yang menjeda program di dalamnya. Skrip diuji dengan `-Restart` (backend siap di port 3000, delapan sumber mengirim lagi); langkahnya ada di PANDUAN_MENJALANKAN.md.
- **Rilis:** kandidat teknis RC 4 (`release/DC-TrafficView-technical-rc4-2026-11-07.zip` beserta `.sha256`) dibuat setelah backend unit 39/39, integrasi 4/4, collector 13/13, frontend 26/26, dan build lulus. Isinya diperiksa: tanpa `.env`, `node_modules`, `.venv`, log, cadangan, atau rahasia; hanya `.env.example` dengan nilai contoh.
- **Tampilan:** kartu "Metrik yang tersedia" pada halaman detail sumber diganti tabel "Cakupan metrik" (status Tersedia atau Tidak dilaporkan beserta nilai terakhir). Scrollbar dibuat lebih tipis, dan halaman selalu dibuka dari posisi paling atas saat berpindah halaman.

### Sesi K3 — 30 menit, interval 1 detik

Jendela pengukuran: 13:27:14 sampai 13:57:44 UTC (20:27 sampai 20:57 WIB). Data dibaca dari tabel `metric_samples` berdasarkan `received_at`.

| Sumber | Sampel | RX/TX terisi | Jeda terpanjang | Jeda > 5 detik | Jeda > 30 detik |
| --- | --- | --- | --- | --- | --- |
| debian-vm | 1.810 | 1.810 | 6,54 detik | 1 | 0 |
| ubuntu-web | 1.825 | 1.825 | 4,07 detik | 0 | 0 |
| ubuntu-db | 1.817 | 1.817 | 4,22 detik | 0 | 0 |

Dari sekitar 1.829 sampel yang diharapkan, kelengkapan 99,0% (Debian), 99,8% (Ubuntu Web), dan 99,3% (Ubuntu DB). Tidak ada jeda di atas 30 detik, sehingga tidak ada sumber yang berstatus terputus selama sesi. Satu jeda 6,54 detik pada Debian (13:28:45 sampai 13:28:51 UTC) melewati ambang aktif 5 detik, dan Ubuntu Web mengalami jeda 4 detik pada menit yang sama; kemungkinan penyebabnya beban di laptop atau backend saat itu, tetapi penyebab pastinya belum dibuktikan. Menit pertama dan terakhir hanya berisi 47 dan 44 sampel karena jendela tidak dimulai dan berakhir tepat pada awal menit.

Selama jendela tersebut Debian mencatat 12 event alert CPU (peringatan dan kritis) yang dibuka lalu dipulihkan dalam 1 sampai 2 detik, pada sekitar 13:28 dan 13:42 UTC. Alert yang berkedip seperti ini perlu ditinjau; perbaikannya (syarat durasi sebelum alert dibuka) dikerjakan kemudian pada hari yang sama, lihat bagian "Perbaikan alert CPU yang berkedip" di bawah.

### Uji putus-pulih (K4) pada Ubuntu Web

Collector Ubuntu Web dihentikan dengan `systemctl stop dctv-collector` (VM, SSH, dan sumber lain tetap hidup), lalu dinyalakan kembali dengan `systemctl start dctv-collector`. Waktu dibaca dari tabel `metric_samples` dan `alert_events`.

| Kejadian | Waktu (UTC) | Keterangan |
| --- | --- | --- |
| Sampel terakhir sebelum berhenti | 14:10:16,79 | collector dihentikan setelah ini |
| Alert sumber terputus (kritis) terbuka | 14:10:47,04 | 30,2 detik setelah sampel terakhir, sesuai ambang terputus 30 detik |
| Sampel pertama setelah dinyalakan | 14:12:25,23 | data masuk kembali |
| Alert sumber terputus tertutup otomatis | 14:12:25,23 | 2 milidetik setelah sampel pertama |

Durasi tanpa data 128,4 detik; alert terbuka selama 98,2 detik. Debian dan Ubuntu Database tetap mengirim data selama uji, sehingga satu sumber yang putus tidak mengganggu sumber lain. Status dihitung dari waktu terima sampel terakhir, sehingga status terlambat (di atas 5 detik) seharusnya tampil sekitar 14:10:22 sampai 14:10:47, tetapi status ini tidak membuka alert dan karena itu tidak tercatat di tabel alert. Tangkapan layar status Terlambat dan Terputus pada dashboard belum dilampirkan. Uji ini baru dilakukan pada Ubuntu Web.

### Uji reboot VM (Ubuntu Database)

VM Ubuntu Database di-reboot dengan `sudo reboot` tanpa menyentuh collector sesudahnya. Pengamatan dilakukan oleh pemantau yang membaca `metric_samples` dan `alert_events` tiap 2 detik.

| Kejadian | Waktu (UTC) | Keterangan |
| --- | --- | --- |
| Sampel terakhir sebelum reboot | 14:15:55,14 | |
| Alert CPU peringatan terbuka | 14:15:55,14 | 85,2%; lonjakan saat VM dimatikan |
| Alert sumber terputus (kritis) terbuka | 14:16:25,56 | 30,4 detik setelah sampel terakhir |
| Sampel pertama setelah boot | 14:17:06,34 | service `dctv-collector` hidup sendiri |
| Alert sumber terputus tertutup | 14:17:06,35 | otomatis; alert CPU naik ke kritis 97,4% saat boot |
| Alert CPU tertutup | 14:17:11,41 | CPU 24,1% |

Durasi tanpa data 71,2 detik. Dua puluh detik setelah pulih terdapat 20 sampel, sesuai interval 1 detik. Uji ini membuktikan service hidup kembali setelah reboot pada Ubuntu Database; Debian dan Ubuntu Web belum di-reboot. Alert CPU saat boot adalah lonjakan beban sesaat yang pulih sendiri dalam sekitar 5 detik.

### Uji ulang pada Ubuntu Database, Debian, dan Ubuntu Web

Tiga skenario dijalankan bersamaan pada sumber berbeda dan diamati oleh pemantau yang membaca `metric_samples` dan `alert_events` tiap 2 detik. Waktu dalam UTC.

| Skenario | Sampel terakhir | Alert terputus (kritis) terbuka | Sampel pertama setelah pulih | Tanpa data | Alert tertutup |
| --- | --- | --- | --- | --- | --- |
| Ubuntu Database: service dihentikan lalu dinyalakan (K4) | 14:20:59,38 | 14:21:29,96 (30,6 detik) | 14:22:12,80 | 73,4 detik | 14:22:12,80 otomatis |
| Debian: reboot VM | 14:21:25,79 | 14:21:56,02 (30,2 detik) | 14:22:42,18 | 76,4 detik | 14:22:42,18 otomatis |
| Ubuntu Web: reboot VM | 14:21:44,23 | 14:22:15,22 (31,0 detik) | 14:23:17,35 | 93,1 detik | 14:23:17,35 otomatis |
| Debian: service dihentikan lalu dinyalakan (K4), dijalankan terpisah | 14:27:02,23 | 14:27:32,90 (30,7 detik) | 14:29:11,02 | 128,8 detik | 14:29:11,02 otomatis |

Pada tiga skenario pertama terdapat 20 sampel dalam 20 detik setelah pulih. Pada uji K4 Debian, alert terputus terbuka dan tertutup sesuai ambang. Pengiriman setelah pulih tidak rata selama sekitar 40 detik (7 sampel pada 20 detik pertama, jeda terpanjang sekitar 15 detik pada 14:29:17 sampai 14:29:32, stabil satu sampel per detik sejak 14:29:47), tetapi penyebabnya bukan Debian: log service Debian mencatat `Connection refused` ke `10.0.2.2:3000` (backend di laptop) pada 21:29:21 sampai 21:29:31 WIB, jeda 14 sampai 15 detik yang sama terjadi pada Ubuntu Web (15,4 detik), Ubuntu Database (14,8 detik), Proxmox, dan VPS HMPS, dan proses backend tercatat dimulai pada 21:29:27 WIB (14:29:27 UTC). Backend dimulai ulang secara manual oleh pelaksana uji pada saat itu, bukan karena kerusakan. Collector Debian terus mencoba dan melanjutkan pengiriman sendiri begitu backend menerima koneksi; sampel selama jeda itu tidak tersimpan (collector tidak menyangga sampel). Jeda pendek 3 sampai 7 detik sesudahnya kemungkinan masa pemanasan backend, tetapi ini dugaan dan belum dibuktikan. Collector Debian dan Ubuntu Web hidup sendiri setelah reboot tanpa dinyalakan manual. Pada Ubuntu Web, alert CPU membuka dan menutup berulang kali dalam sekitar 6 detik saat boot (14:23:17 sampai 14:23:23; nilai 100%, 87,9%, 55,2%, 19,2%), yaitu lonjakan beban saat VM menyala; ini menambah bukti bahwa alert CPU berkedip dan membutuhkan syarat durasi sebelum dibuka.

### Uji K4 dengan tangkapan layar dashboard (Ubuntu Database dan Ubuntu Web)

Collector dihentikan dengan `systemctl stop dctv-collector` lalu dinyalakan kembali, sambil dashboard diamati dan difoto. Waktu dalam WIB, dibaca dari `metric_samples` dan `alert_events`.

| Kejadian | Ubuntu Database | Ubuntu Web |
| --- | --- | --- |
| Sampel terakhir sebelum dihentikan | 22:29:00,96 | 22:35:16,46 |
| Status Terlambat seharusnya tampil | 22:29:05 sampai 22:29:31 | 22:35:21 sampai 22:35:46 |
| Alert sumber terputus (kritis) terbuka | 22:29:31,12 (30,2 detik) | 22:35:46,70 (30,2 detik) |
| Sampel pertama setelah dinyalakan | 22:30:21,14 | 22:36:13,08 |
| Alert tertutup otomatis | 22:30:21,14 | 22:36:13,08 |
| Tanpa data | 80,2 detik | 56,6 detik |

Tangkapan layar yang tersedia: status **Terlambat** pada Ubuntu Web (lencana kuning di pojok kanan atas dan baris Kesegaran sampel, bilah atas 7 / 8, waktu sampel 22:35:17), dan status **Aktif** setelah pulih pada Ubuntu Web (waktu sampel 22:36:16, bilah atas 8 / 8) serta pada Ubuntu Database (22:30:38, 8 / 8). Tangkapan layar status **Terputus** pada keduanya belum dilampirkan. Alert yang tampil di halaman Alerts pada 22:30:39 sampai 22:32:04 berasal dari container `hermes-agent` di Proxmox milik teman (CPU sampai 99,5% dan RAM 85,3%, dibuka dan ditutup otomatis), bukan dari VM yang diuji. Selama uji Ubuntu Database, collector laptop sempat terjeda 136 detik (22:24:34 sampai 22:26:50) karena jendela PowerShell-nya berada dalam mode seleksi teks; collector kemudian dijalankan tanpa jendela dengan log di `logs\collector-laptop.log`.

### Perbaikan alert CPU yang berkedip

Alert CPU, RAM, dan disk sebelumnya dibuka dan ditutup pada sampel pertama yang melewati atau kembali di bawah ambang, sehingga lonjakan sesaat saat VM menyala atau dimatikan menghasilkan rangkaian event buka-tutup dalam 1 sampai 2 detik (12 event pada Debian saat sesi K3; pada Ubuntu Web nilai 100%, 87,9%, 55,2%, 100%, 19,2% dalam sekitar 6 detik).

- **Perubahan:** `be/src/alerts.js` kini menerapkan perubahan tingkat alert (buka, naik, turun, tutup) hanya setelah kondisi yang sama bertahan selama `ALERT_SUSTAIN_SECONDS` detik (default 10; 0 mengembalikan perilaku langsung). Hitungan tunda disimpan di memori backend, sedangkan alert yang sudah aktif tetap tersimpan di MySQL. Alert sumber terputus tidak terpengaruh karena sudah memakai ambang 30 detik. Selama perubahan ditunda, pesan alert aktif tidak diubah agar cocok dengan tingkat yang berlaku.
- **Pengujian:** 7 tes unit baru (nilai default dan lingkungan, lonjakan sesaat, urutan CPU nyata saat Ubuntu Web menyala, buka dan tutup setelah durasi penuh, penurunan sesaat, eskalasi, durasi 0) dan 1 tes integrasi MySQL yang menjalankan alur penuh dengan durasi 10 detik (belum terbuka pada detik 5, terbuka pada detik 10, penurunan sesaat tidak menutup, tertutup pada detik 23, hanya dua event tercatat). Hasil: backend unit 36 tes lulus dan integrasi 4 tes lulus. Tes integrasi lama memakai `ALERT_SUSTAIN_SECONDS=0` karena memeriksa perilaku alert dasar.
- **Konsekuensi:** alert CPU nyata kini muncul paling cepat 10 detik setelah beban tinggi bertahan; lonjakan yang lebih pendek tidak lagi tercatat sebagai alert.
- **Verifikasi pada VM nyata (7 November 2026):** backend dimulai ulang pada 21:43:00 WIB dengan kode baru, lalu Ubuntu Web di-reboot. Reboot pertama macet pada tahap boot (7 menit tanpa data, port 22 tertutup) dan baru pulih setelah Machine > Reset di VirtualBox, seperti Ubuntu Database pada pagi hari; ini masalah VM atau VirtualBox, bukan aplikasi. Setelah boot, sampel pertama masuk pukul 14:53:15 UTC dan collector hidup sendiri. CPU melonjak pada 4 detik pertama (89,2%, 77,1%, 62,1%, 93,5%; tiga sampel di atas 70%, satu di atas 90%), tetapi **tidak ada event alert CPU sama sekali**; satu-satunya event adalah alert sumber terputus (terbuka 14:45:51, tertutup 14:53:15), sesuai perilaku yang benar. Pada reboot sebelum perbaikan, Ubuntu Web menghasilkan lima event CPU dalam sekitar 6 detik. Verifikasi ini baru satu kali dan hanya pada Ubuntu Web.

### Perbaikan status sumber yang bolak-balik (Proxmox dan VPS HMPS)

Pada halaman web, sumber yang datanya diambil berkala lewat API terlihat bolak-balik antara aktif dan kedaluwarsa. Penyebabnya, backend dan frontend memakai satu ambang aktif 5 detik untuk semua sumber, sedangkan jeda alami antar sampelnya berbeda. Pengukuran 5 menit pada 7 November 2026 (15:05 UTC) dari `metric_samples`:

| Sumber | Jeda rata-rata | Jeda di atas 5 detik | Keterangan |
| --- | --- | --- | --- |
| debian-vm, ubuntu-web, ubuntu-db | 1,0 detik | 0 | collector VM, tidak terdampak |
| proxmox-home, proxmox-lxc-101, proxmox-lxc-103 | 5,0 detik (maks 5,6) | sekitar 28 dari 58 | sekitar separuh siklus melewati 5 detik |
| hmps-vps | 10,0 detik (maks 11,3) | 29 dari 29 | sekitar separuh waktu berstatus kedaluwarsa |

- **Perubahan:** ambang aktif per sumber kini minimal dua kali jeda alaminya ditambah 1 detik, tetapi tidak melewati ambang terputus. Jeda yang dipakai: collector 1 detik, Proxmox 5 detik, VPS HMPS 10 detik. Hasilnya: collector VM tetap 5 detik (sesuai K4), Proxmox 11 detik, VPS HMPS 21 detik, dan ambang terputus tetap 30 detik untuk semua. Fungsinya ada di `be/src/statusThresholds.js` (`effectiveFreshMs`) dan dipakai `sourceStatus`/`mapSource` di backend serta `sourceStatus` dan `liveStatus` di frontend.
- **Pengujian:** 3 tes backend dan 1 tes frontend baru (ambang tiap jenis sumber, batas dengan ambang terputus, `mapSource` memakai ambang provider). Hasil: backend unit 39 tes lulus, integrasi 4 tes lulus, frontend 26 tes lulus, build produksi lulus.
- **Konsekuensi:** nilai "aktif ≤ 5 detik" di menu Konfigurasi kini berlaku penuh untuk collector VM; untuk Proxmox dan VPS HMPS ambang efektifnya lebih longgar mengikuti jeda pengambilan datanya.
- **Verifikasi terhadap data nyata (7 November 2026, 22:10 WIB):** kode `be/src/metrics.js` dijalankan terhadap data hidup di MySQL selama 60 detik, status dihitung tiap detik dengan ambang lama (5 detik untuk semua) dan ambang baru. Hasil: `hmps-vps` aktif 48% dengan 12 kali berubah status pada ambang lama, dan 100% dengan 0 perubahan pada ambang baru; `proxmox-home`, `proxmox-lxc-101`, dan `proxmox-lxc-103` aktif 95% dengan 6 perubahan pada ambang lama, dan 100% dengan 0 perubahan pada ambang baru; collector VM (debian-vm, ubuntu-web, ubuntu-db) 100% aktif pada keduanya. `windows-laptop` 0% aktif pada keduanya karena collector laptop tidak sedang mengirim, sehingga dashboard menampilkan 7 dari 8 sumber aktif.
- **Belum diamati di dashboard:** backend yang sedang berjalan (dimulai 21:43 WIB) masih memakai kode lama sampai dimulai ulang, jadi tampilan web setelah perubahan ini belum dilihat.

### Yang belum dibuktikan

- Perbaikan status Proxmox dan VPS HMPS yang bolak-balik belum diamati di dashboard (perlu backend dimulai ulang).
- Perbaikan alert CPU yang berkedip sudah diverifikasi satu kali pada Ubuntu Web; belum diulang pada Debian dan Ubuntu Database.
- Uji putus-pulih (K4) sudah dijalankan pada ketiga VM; deteksi, alert, dan penutupan alert berfungsi pada semuanya. Pengiriman Debian yang tidak rata setelah pulih disebabkan backend di laptop dimulai ulang pada waktu itu (semua sumber terdampak), bukan oleh collector Debian; restart tersebut dilakukan manual oleh pelaksana uji.
- Uji reboot sudah lulus pada ketiga VM.
- Tangkapan layar status Terputus pada dashboard saat uji K4 belum dilampirkan; status Terlambat dan pemulihan sudah ada.
- Tampilan baru (tabel cakupan metrik, scrollbar, posisi awal halaman) diperiksa lewat build dan tes komponen; tabel cakupan terlihat benar pada tangkapan layar tiga VM, sedangkan perilaku scroll ke atas belum dikonfirmasi di browser.
- Penandatanganan UAT K1–K4 oleh kelompok dan deployment ke VPS belum dikerjakan; VPS yang tersedia milik teman (disewa di Hostdata) dan hanya dapat dibaca lewat API monitoring.

## Batasan dan tindak lanjut

Catatan: poin 3 (ambang K4), 8 (VPS/HTTPS), dan 10 (formulir sumber) di bawah telah ditangani pada pembaruan 6 November 2026; poin 1 (RX/TX Debian), 2 (interval 1 detik dan sesi 30 menit), dan 5 (service systemd) telah ditangani pada pembaruan 7 November 2026 di atas. Poin 5 telah dibuktikan lewat uji reboot pada ketiga VM Linux (7 November 2026). Poin 4 telah dibuktikan pada ketiga VM (7 November 2026); pengiriman Debian yang sempat tidak rata setelah pulih disebabkan backend dimulai ulang saat itu, bukan collector Debian.

1. Keempat sumber terakhir terdeteksi aktif, tetapi collector Debian belum mengirim RX/TX: API riwayat mencatat 0 titik trafik dalam 5 menit. Perbarui salinan collector di Debian dengan versi repository yang sekarang, pastikan token Debian cocok, lalu verifikasi kembali.
2. K3 belum lulus: interval tiga collector VM saat ini lima detik, bukan satu detik, dan belum ada pengukuran 30 menit. Panduan uji dan pencatatan disiapkan di `CHECKLIST_UAT_WBS.md`.
3. K4 belum mendapat persetujuan akhir karena ambang 5 detik dalam laporan berbeda dari ambang status 15/30 detik yang diterapkan. Jangan menyatakan K4 lulus sebelum kelompok menetapkan interpretasi dan ambang yang dipakai.
4. Uji putus-pulih semua sumber secara manual belum diulang dalam sesi verifikasi terbaru. Hasil putus-pulih Ubuntu Database dan Web yang terdahulu tetap tercatat; uji Debian dan Windows khusus untuk transisi status perlu bukti baru.
5. Collector Linux dijalankan lewat sesi SSH atau foreground dan tidak otomatis kembali setelah VM reboot. Panduan memuat langkah menjalankannya kembali; service systemd belum disiapkan.
6. Uji penerimaan formal K1–K4 dan uji pengguna oleh kelompok belum dicatat. Hasil otomatis tidak boleh dilaporkan sebagai persetujuan pengguna.
7. Pemeriksaan keamanan akhir yang memerlukan hak admin/root, termasuk tinjauan konfigurasi SSH efektif, belum dilakukan. Snapshot collector hanya pemeriksaan terbatas, bukan audit menyeluruh.
8. Dashboard berjalan di jaringan lab melalui HTTP. HTTPS, backup MySQL terjadwal, dan uji instalasi/deployment untuk VPS belum dituntaskan. VPS Linux itu milik teman kelompok (disewa di Hostdata) dan dipinjam untuk proyek ini; kelompok hanya memegang akses baca lewat API monitoring, bukan akses SSH. Instalasi aplikasi, HTTPS, dan backup di VPS tersebut belum dikerjakan atau dibuktikan dan memerlukan akses SSH dari pemiliknya.
9. Pemeriksaan browser setelah integrasi membuka halaman Proxmox dan mengonfirmasi data tampil. Pemeriksaan visual/responsif lengkap untuk seluruh halaman dan UAT oleh pengguna masih diperlukan sebelum klaim rilis final.
10. Penambahan sumber baru masih memerlukan token unik dan pendaftaran pada konfigurasi/schema backend; belum ada formulir pendaftaran sumber di UI.

## Pembaruan verifikasi Proxmox — 5 November 2026

- Halaman `/proxmox` dibuka di browser dan memuat data aktual dari node `home`, tiga LXC (dua berjalan, satu berhenti), dan dua storage. Contoh snapshot node pada verifikasi: CPU 12,1%, memori 68,1%, root filesystem 59,3%; angka berubah mengikuti keadaan node.
- Dua pembacaan API berurutan menghasilkan RX/TX aktual untuk container yang berjalan. Laju dihitung dari selisih counter byte; jika tidak ada byte baru selama interval, laju dapat 0. Pembacaan pertama dan counter yang reset tetap kosong.
- Backend lama yang tidak memiliki rute tersebut dimulai ulang agar memuat implementasi baru. MySQL melaporkan sehat dan halaman kemudian berhasil menerima data. Akses dashboard memerlukan sesi; koneksi backend ke Proxmox hanya memakai HTTPS GET.
- Regresi setelah perubahan: backend unit 17/17, backend integrasi MySQL 1/1, frontend 21/21 pada 12 berkas, collector Python 12/12, dan build frontend lulus. Tes integrasi memakai database sementara `dctv_it_*`, yang dibersihkan setelah selesai; `dctrafficview` dan `db_datacenter` tidak diubah oleh tes integrasi.
- Batasan (catatan 5 November 2026; **sudah tidak berlaku**: nilai Proxmox dan VPS HMPS kini tersimpan di `metric_samples` dan ikut riwayat serta CSV/Excel; pada 7 November 2026 22:45 WIB terdapat 3.491 sampel untuk `proxmox-home`, `proxmox-lxc-101`, dan `proxmox-lxc-103` masing-masing, serta 1.777 untuk `hmps-vps`, sejak 06:22 WIB setelah data sampel dikosongkan pagi itu): Proxmox dipoll langsung setiap 5 detik, tetapi nilainya belum disimpan ke riwayat MySQL DC-TrafficView/CSV. API saat ini melaporkan tiga LXC dan tidak ada QEMU VM. Secret token yang sempat dibagikan di percakapan perlu dicabut dan diganti oleh pemilik Proxmox.
# Integrasi VPS teman — 5 November 2026

Backend menyediakan `GET /api/vps-teman/metrics`, `/history?minutes=1..60`, dan `/bench`, semuanya memerlukan sesi login. Backend menggunakan HTTPS GET dengan kunci di `be/.env`; permintaan metrik bersamaan dibagi melalui cache lima detik. Kesalahan autentikasi dan pembatasan laju diberi jeda untuk mencegah percobaan berulang. Dashboard menampilkan ringkasan dan sebelas section scope basic, serta grafik riwayat CPU/RAM dan jaringan. Hasil benchmark terakhir hanya dibaca ketika pengguna menekan tombol; tidak ada permintaan benchmark POST.

Sumber ini tidak dicatat sebagai collector MySQL dan tidak termasuk hitungan sumber aktif yang ada. Riwayat berasal dari server teman, maksimal 60 menit, dan belum masuk CSV proyek. Verifikasi otomatis backend dan komponen menggunakan respons pengujian. Percobaan jaringan langsung dari lingkungan pengerjaan tidak berhasil menghubungi API, sehingga tampilan metrik aktual masih memerlukan verifikasi saat backend dijalankan dengan koneksi server yang tersedia.


## Penyempurnaan visual VPS — 5 November 2026

Halaman VPS kini menampilkan empat grafik terpisah: CPU, RAM, RX/TX (Mbps), dan baca/tulis disk (MB/s). Filter tersedia untuk 5/15/30/60 menit, dengan tombol jeda/lanjutkan pembaruan dan pembaruan manual. Panel identitas server, kapasitas volume, penggunaan per core, load, koneksi, serta latensi menggantikan daftar JSON yang panjang. Seluruh field API tetap dapat dibuka pada Detail teknis lengkap; array fitur CPU tampil sebagai tag. Tabel pengukuran menyediakan alternatif membaca grafik. Waktu sampel menggunakan WIB dan satuan ukuran ditampilkan sesuai metrik.

Verifikasi: 24 tes frontend pada 14 file lulus dan build Vite lulus. Pemeriksaan browser setelah login mengonfirmasi sampel aktual dan empat grafik terisi: riwayat 15 menit memiliki 180 titik, kemudian filter 5 menit memiliki 60 titik. Tombol jeda berubah menjadi Lanjutkan dan pembaruan dapat dilanjutkan. Tampilan diperiksa pada viewport desktop serta 390×844; pembacaan lebar dokumen 375 px tidak melampaui viewport 390 px. Pemeriksaan ini menggantikan batasan koneksi langsung yang dicatat pada awal integrasi: data API kini berhasil tampil pada aplikasi lokal. Empat sumber collector lokal sedang terputus pada saat pemeriksaan; status itu tidak diubah oleh pengembangan visual VPS.

Pengolahan grafik menyortir waktu, mengubah satuan byte/detik, mempertahankan null, dan menyisipkan pemisah pada jeda sampel; tidak menghasilkan nilai pengganti.

## Suhu host Proxmox — 5 November 2026

Ditambahkan panel Suhu host Proxmox. Backend membaca sensorsOutput (JSON lm-sensors) pada status node bila tersedia, atau mencoba GET /api2/json/nodes/home/hardware/sensors/temperature/cpu. Respons sensor dipetakan hanya ketika memiliki angka suhu Celsius yang valid; kegagalan sensor tidak menggagalkan metrik node/guest/storage. Endpoint tambahan diperiksa maksimal sekali per menit. Panel menampilkan nama sensor, suhu dan waktu pengukuran; suhu host tidak dianggap suhu tiap guest.

Verifikasi aktual: GET status node berhasil HTTP 200 tetapi tidak berisi field sensor/thermal/temperature. GET hardware/sensors dan hardware/sensors/temperature mengembalikan HTTP 501. Pembaca baru terhadap server aktual menghasilkan readings kosong dengan alasan endpoint sensor suhu belum tersedia. Pemilik server perlu mengekspos data sensor yang sudah dipakai sistem notifikasinya melalui API baca-saja agar suhu aktual dapat ditampilkan. Tidak ada perubahan konfigurasi pada server teman.

### Pembaruan endpoint thermal Proxmox

Pemilik server menyediakan GET /api2/json/thermal dengan autentikasi token Proxmox yang sama. Backend kini memprioritaskan endpoint ini, memvalidasi node dan unit celsius, serta menampilkan CPU dan seluruh sensor bernilai valid pada panel Suhu host Proxmox. Pembacaan mengikuti polling overview; token tetap hanya di backend.

Verifikasi 5 November 2026: endpoint mengembalikan HTTP 200. Pembaca integrasi berhasil menghasilkan CPU 70 °C, acpitz 72 °C, x86_pkg_temp 70 °C, pch_skylake 68 °C pada satu snapshot pukul 14:53:31 UTC. Nilai tersebut adalah sampel aktual sesaat, bukan konstanta tampilan. Seluruh 23 tes backend lulus, termasuk pemetaan thermal dan penolakan node/unit yang tidak sesuai. Catatan sebelumnya tentang endpoint sensor tidak tersedia berlaku untuk jalur hardware/sensors; endpoint custom thermal kini tersedia. Mulai ulang backend untuk memuat pembaca baru.


## Penyatuan dashboard infrastruktur — 5 November 2026

Bagian ini menggantikan batasan integrasi lama yang menyebut Proxmox/HMPS terpisah dan tidak tersimpan.

### Arsitektur dan inventaris

Delapan sumber terlihat: `windows-laptop`, `debian-vm`, `ubuntu-web`, `ubuntu-db`, `proxmox-home`, `proxmox-lxc-101`, `proxmox-lxc-103`, `hmps-vps`. CT 102 dikecualikan. Registry menyimpan provider, jenis perangkat, induk, visibilitas, kemampuan metrik, runtime, dan kesegaran pengumpulan. Host dan container tidak dijumlahkan sebagai kapasitas fisik.

Collector POST dan adapter API memakai layanan penerimaan yang sama: validasi, transaksi sampel dan metadata, evaluasi alert, commit, kemudian Socket.IO. Waktu sampel yang duplikat/lebih lama tidak menggantikan sampel terbaru. Polling backend untuk Proxmox dan HMPS terjadwal 5 detik, tanpa permintaan bertumpuk per provider; waktu respons API dapat memperpanjang jarak antarhasil. Kegagalan API menyimpan pesan aman tanpa memajukan waktu sukses atau mengisi nol.

Migrasi MySQL dapat dijalankan ulang. Riwayat collector, pengaturan, akun, dan label rack lama tetap dipertahankan. Kolom penggunaan yang tidak tersedia dapat null. Tambahan riwayat: suhu CPU, disk baca/tulis byte per detik, latensi DNS ms. Detail teknis/sensor lain berupa snapshot terbaru. Retensi metrik 30 hari, pembersihan saat startup dan setiap 24 jam. Database teman `db_datacenter/tbl_traffic` tidak disentuh.

### API dan navigasi

- `/api/overview`, `/api/sources`, `/api/sources/:id/history`, `/api/racks`, `/api/reports/metrics.csv` memakai inventaris terlihat yang sama.
- `GET /api/sources/:id`: metadata, capabilities, runtime, collectionStatus, sample, details; memerlukan sesi.
- `GET /api/integrations`: status konfigurasi dan waktu pembacaan, tanpa token.
- `POST /api/integrations/check`: administrator memicu pemeriksaan baca-saja. Akses penyedia tetap GET.
- Event: `metrics:update`, `source:status`, `alert:update`, `event:new`; siaran setelah penyimpanan sukses.
- CSV maksimal 100 sumber dan 30 hari. Sel kosong mempertahankan celah serta memakai agregasi grafik yang sama.
- Dashboard menggantikan Ringkasan. Resources berisi inventaris dan `/resources/:id` dengan Ringkasan, Grafik & Riwayat, Detail Teknis. Halaman lama dialihkan. Sidebar menjadi tujuh menu.
- Suhu Proxmox berasal dari `/api2/json/thermal`, khusus host; container tidak mewarisinya. Nilai yang tidak disediakan API, termasuk pemeriksaan keamanan, tetap belum tersedia.

### Hasil pengujian aktual

| Pemeriksaan | Hasil |
| --- | --- |
| Backend unit | 23 tes lulus |
| Integrasi MySQL | 2 tes alur lulus: migrasi berisi data, registry 8, CT102 tersembunyi, parent, nullable, auth, riwayat/CSV, Socket.IO, gagal/pulih API, stopped/offline, retensi, persistensi setelah pool dibuka ulang |
| Collector Python | 12 tes lulus |
| Frontend | 20 tes lulus pada 11 berkas |
| Build produksi FE | Lulus |
| API nyata setelah restart backend | 8 sumber; empat API aktif, empat collector lokal terputus pada saat pemeriksaan |
| CSV nyata | HTTP 200, berisi seluruh 8 ID sumber |
| MySQL vs Socket.IO nyata | Proxmox home CPU 5.91% dan suhu 67 C sama persis pada sampel yang diperiksa |
| Data lama | Debian 3542, Ubuntu Database 5601, Ubuntu Web 5309, Windows 33790 sampel tetap ada pada pemeriksaan |
| Browser desktop | Dashboard 8 sumber, filter Proxmox 3/8, detail sensor, grafik suhu tersimpan, jeda/lanjut, detail teknis, Reports 8 pilihan, rack 8, pemeriksaan integrasi sukses |
| Browser layar kecil | Resources diuji pada viewport 390x844; lebar dokumen 375 sama dengan lebar konten, tanpa overflow halaman. Tabel dapat digulir dalam kontainernya |
| Navigasi lama | `/vps-teman` menuju `/resources/hmps-vps`; `/ringkasan` menuju `/dashboard` |

API Proxmox dan HMPS menghasilkan sampel nyata yang bertambah setelah backend dimulai ulang. Riwayat eksternal mulai pada 5 November 2026 sekitar 15:49 UTC; data sebelum itu tidak diisi ulang. Pengujian kegagalan API, reset counter, container berhenti, serta retensi dilakukan melalui tes terkontrol, bukan dengan mematikan server teman.

### Batas verifikasi

Empat collector lokal sedang tidak berjalan pada pemeriksaan akhir, sehingga penerimaan langsung keempat collector tidak diulang pada tugas penyatuan ini; data sebelumnya tetap ada dan tes collector lulus. Status terputus ditampilkan dengan nilai terakhir dan waktu pembacaan. Keterlambatan jaringan layanan eksternal dapat menghasilkan celah nyata pada grafik. Pengujian responsif dilakukan melalui browser desktop dengan viewport kecil, bukan perangkat fisik. Tidak ada perubahan database teman, kredensial, atau deployment publik.

Panduan operasi terbaru ada di `PANDUAN_MENJALANKAN.md`, termasuk restart backend dan diagnosis EADDRINUSE port 3000.

Bukti visual pemeriksaan: [Dashboard infrastruktur](bukti/dashboard-infrastruktur.jpg).
