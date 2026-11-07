<div align="center">

# DC-TrafficView

**Dashboard monitoring infrastruktur real-time** untuk laptop, VM Linux, Proxmox, dan VPS.
CPU, RAM, disk, dan traffic jaringan dalam satu tampilan, lengkap dengan status kesegaran data, alert otomatis, dan riwayat 30 hari.

![Node.js](https://img.shields.io/badge/Node.js-20.19%2B-339933?logo=node.js&logoColor=white)
![React](https://img.shields.io/badge/React-Vite-61DAFB?logo=react&logoColor=black)
![MySQL](https://img.shields.io/badge/MySQL-Laragon-4479A1?logo=mysql&logoColor=white)
![Python](https://img.shields.io/badge/Collector-Python%20%2B%20psutil-3776AB?logo=python&logoColor=white)
![Socket.IO](https://img.shields.io/badge/Live-Socket.IO-010101?logo=socket.io&logoColor=white)
![Tes](https://img.shields.io/badge/tes-39%20%2B%204%20backend%20%C2%B7%2013%20collector%20%C2%B7%2026%20frontend-2E7D6B)

<img src="docs/screenshots/detail-sumber.png" alt="Halaman detail sumber DC-TrafficView" width="900">

*Halaman detail sumber: CPU, RAM, disk, RX/TX, status kesegaran data, dan cakupan metrik.*

</div>

> Proyek mata kuliah **Manajemen Proyek**, Kelompok 3. Aplikasi ini untuk jaringan lokal pengembangan dan belum memakai TLS; jangan membuka port backend ke internet.

---

## Fitur utama

| | Fitur | Keterangan |
|---|---|---|
| 📊 | **Dashboard dan Resources** | Kesehatan seluruh sumber, inventaris dengan pencarian dan filter penyedia/OS/status, serta halaman detail dengan tab Ringkasan, Grafik & Riwayat, dan Detail Teknis. |
| ⚡ | **Data langsung** | Collector Python mengirim metrik tiap 1 detik; dashboard diperbarui lewat Socket.IO tanpa memuat ulang halaman. |
| 🚦 | **Status kesegaran data** | Aktif, Terlambat, atau Terputus. Batasnya dapat diatur dari Konfigurasi tanpa memulai ulang backend. |
| 🔔 | **Alert dan event** | Alert CPU, RAM, disk, dan sumber terputus; terbuka dan tertutup otomatis, dengan syarat durasi agar lonjakan sesaat tidak membuat alert berkedip. Webhook Slack/Discord opsional. |
| 📈 | **Grafik dan laporan** | Riwayat sampai 30 hari dengan tabel alternatif, ekspor **CSV** dan **Excel (.xlsx)** berformat. |
| 🖥️ | **Banyak jenis sumber** | Laptop Windows, VM Linux, Proxmox VE (host dan container), dan VPS lewat API read-only. |
| 🔐 | **Akses dan audit** | Login berbasis sesi dengan tiga peran, kata sandi di-hash bcrypt, dan log aktivitas administrator. |
| ➕ | **Registrasi sumber** | Administrator menambah sumber baru dari UI; token agen dibuat otomatis dan hanya tampil sekali. |
| 🗄️ | **Cadangan** | Skrip backup dan restore MySQL dengan verifikasi jumlah baris. |

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/status-terlambat.png" alt="Status Terlambat"><br><sub><b>Status Terlambat</b> saat data lebih dari 5 detik, dan penghitung sumber aktif ikut turun.</sub></td>
    <td width="50%"><img src="docs/screenshots/alert-sumber-terputus.png" alt="Alert sumber terputus"><br><sub><b>Alert sumber terputus</b> setelah 30 detik tanpa data; tertutup otomatis saat data kembali.</sub></td>
  </tr>
</table>

---

## Cara kerja

```mermaid
flowchart LR
  subgraph S["Sumber data"]
    W["Laptop Windows<br/>collector Python"]
    V["3 VM Linux<br/>collector + service systemd"]
    P["Proxmox VE<br/>API read-only"]
    H["VPS HMPS<br/>API read-only"]
  end
  W -- "POST /api/metrics<br/>token agen, tiap 1 dtk" --> B
  V -- "POST /api/metrics<br/>+ /api/security" --> B
  P -. "GET tiap 5 dtk" .-> B
  H -. "GET tiap 5 dtk" .-> B
  B["Backend<br/>Node.js + Express"] --> D[("MySQL<br/>riwayat 30 hari")]
  B -- "Socket.IO<br/>alert:update, event:new" --> F["Dashboard<br/>React + Vite"]
  F -- "REST + sesi login" --> B
  B -. "webhook opsional" .-> N["Slack / Discord"]
```

- **Collector** (Python dan psutil) di laptop dan VM mengirim sampel dengan token agen. Di VM Linux collector berjalan sebagai **service systemd** (`Restart=always`) sehingga hidup sendiri setelah reboot.
- **Proxmox dan VPS** dibaca backend lewat API read-only (hanya `GET`), termasuk saat browser ditutup. Token hanya berada di backend.
- Nilai yang tidak tersedia tetap kosong, tidak diganti nol. Perangkat yang berhenti dibedakan dari pengumpulan yang terputus.

### Status kesegaran data

Status dihitung dari umur sampel terakhir. Batas default dapat diubah di **Konfigurasi > Ambang > Ambang kesegaran data**.

| Status | Collector VM dan laptop | Proxmox | VPS HMPS |
|---|---|---|---|
| **Aktif** | sampai 5 detik | sampai 11 detik | sampai 21 detik |
| **Terlambat** | 5 sampai 30 detik | 11 sampai 30 detik | 21 sampai 30 detik |
| **Terputus** (membuka alert) | lebih dari 30 detik | lebih dari 30 detik | lebih dari 30 detik |

Sumber yang datanya diambil berkala lewat API punya jeda alami antar sampel (Proxmox sekitar 5 detik, VPS HMPS sekitar 10 detik), jadi batas Aktif-nya otomatis dibuat minimal dua kali jeda ditambah 1 detik agar tidak berkedip. Sumber yang belum pernah mengirim berstatus *menunggu*.

### Alert

Alert CPU, RAM, dan disk memakai ambang dari **Konfigurasi**. Perubahan tingkat (buka, naik, turun, tutup) baru diterapkan setelah kondisinya bertahan `ALERT_SUSTAIN_SECONDS` detik (default 10; `0` berarti langsung). Alert sumber terputus terbuka sekitar 30 detik setelah sampel terakhir dan tertutup otomatis begitu data masuk lagi.

---

## Sumber yang dipantau

| ID sumber | Perangkat | Cara pengumpulan | Jeda data |
|---|---|---|---:|
| `windows-laptop` | Laptop Windows | collector Python | 1 detik |
| `debian-vm` | VM Debian | collector + service systemd | 1 detik |
| `ubuntu-web` | Ubuntu Server Web | collector + service systemd | 1 detik |
| `ubuntu-db` | Ubuntu Server Database | collector + service systemd | 1 detik |
| `proxmox-home`, `proxmox-lxc-101`, `proxmox-lxc-103` | host Proxmox VE dan dua container (CT 102 disembunyikan) | API Proxmox, read-only | sekitar 5 detik |
| `hmps-vps` | VPS HMPS | API monitoring, read-only | sekitar 10 detik |

Host dan container punya hubungan induk-anak; kapasitasnya tidak dijumlahkan sebagai kapasitas fisik. Proxmox dan VPS HMPS adalah **server milik teman kelompok yang dipinjam**, dibaca lewat API tanpa akses SSH, sehingga ketersediaan datanya bergantung pada pemiliknya.

---

## Mulai cepat (Windows)

**Prasyarat:** Node.js 20.19+ atau 22.12+, Python 3.10+, dan MySQL Laragon aktif di `127.0.0.1:3306` (bawaan Laragon: `root`, kata sandi kosong). Apache tidak diperlukan. Backend membuat database `dctrafficview` dan tabelnya saat pertama dijalankan.

```powershell
git clone https://github.com/faturrahman82/Dc-TrafficView.git
cd Dc-TrafficView

# 1. Konfigurasi (isi nilai privat, jangan commit .env)
copy be\.env.example be\.env
copy collector\.env.example collector\.env

# 2. Pasang dependensi
cd be; npm install; cd ..\fe; npm install; cd ..
py -m venv collector\.venv
collector\.venv\Scripts\python.exe -m pip install -r collector\requirements.txt

# 3. Jalankan backend, collector laptop, dan frontend tanpa jendela
powershell -ExecutionPolicy Bypass -File scripts\start-local.ps1 -Frontend
```

Buka **http://localhost:5173** dan login dengan `ADMIN_USERNAME` dan `ADMIN_PASSWORD` dari `be/.env`.

- Di `be/.env` isi `SESSION_SECRET`, `ADMIN_PASSWORD` (minimal 12 karakter), dan token untuk Windows, Debian, Ubuntu Web, dan Ubuntu Database (masing-masing minimal 24 karakter dan berbeda). Contoh membuat secret acak: `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`.
- Di `collector/.env` isi `AGENT_TOKEN` dengan nilai `AGENT_TOKEN_WINDOWS`, lalu `BACKEND_URL=http://127.0.0.1:3000`, `SOURCE_ID=windows-laptop`, dan `DISK_PATH=C:\`.
- `scripts\start-local.ps1` menjalankan proses **tanpa jendela** dengan log di `logs\`. Alasannya: di Windows, mengklik atau menyeleksi teks di konsol PowerShell menjeda program di dalamnya. Opsi `-Restart` memulai ulang, dan `scripts\stop-local.ps1 -Frontend` menghentikan semuanya.
- Setelah laptop dinyalakan ulang, jalankan perintah start lagi. Collector di VM Linux tidak perlu, karena hidup sendiri.

Langkah harian dan penanganan port 3000 yang terpakai ada di [PANDUAN_MENJALANKAN.md](PANDUAN_MENJALANKAN.md).

<details>
<summary><b>Menjalankan tiap bagian secara manual</b></summary>

Buka tiga terminal dari root repositori:

```powershell
cd be
npm install
npm start
```

`npm run dev` hanya untuk pengembangan backend (restart otomatis saat berkas berubah).

```powershell
cd fe
npm install
npm run dev
```

```powershell
py -m venv collector/.venv
collector/.venv/Scripts/python.exe -m pip install -r collector/requirements.txt
collector/.venv/Scripts/python.exe collector/collector.py
```

Buka `http://localhost:5173`. Vite mendengarkan di alamat IPv6 loopback, jadi gunakan `localhost` dan bukan `127.0.0.1`.
</details>

<details>
<summary><b>Suhu prosesor laptop Windows (opsional)</b></summary>

Collector dapat membaca suhu prosesor lewat [LibreHardwareMonitor](https://github.com/LibreHardwareMonitor/LibreHardwareMonitor). Unduh rilis resminya, jalankan (sebagai Administrator bila sensor tidak muncul), lalu pada **Options → Remote Web Server** pilih alamat loopback `127.0.0.1`, port `8085`, dan aktifkan **Run**. Pastikan `http://127.0.0.1:8085/data.json` terbuka, lalu isi `collector/.env`:

```dotenv
LHM_URL=http://127.0.0.1:8085/data.json
```

Mulai ulang collector Windows. Jika sensor tidak tersedia, kolom suhu tetap kosong ("Belum tersedia"). Jalankan server LHM hanya pada `127.0.0.1`; jangan buka port 8085 ke jaringan. Ini membaca suhu prosesor, bukan kecepatan kipas, dan tidak mengukur suhu VM.
</details>

<details>
<summary><b>Menghubungkan VM Linux di VirtualBox</b></summary>

Backend harus menyala di port 3000. Pada adapter NAT VirtualBox, host terlihat dari guest sebagai `10.0.2.2`. Dari **PowerShell Administrator**, izinkan hanya subnet NAT ke port backend:

```powershell
New-NetFirewallRule -DisplayName 'DC-TrafficView VirtualBox NAT metrics' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 3000 -RemoteAddress 10.0.2.0/24 -Profile Any
```

Pada VM Ubuntu, pakai **Adapter 1 = NAT** (menjangkau backend lewat `10.0.2.2`) dan **Adapter 2 = Host-only** (komunikasi privat dan SSH dari laptop). Pastikan OpenSSH Server aktif. SSH forwarding `2222 -> 22` pada Debian hanya untuk administrasi; metrik dikirim lewat HTTP ke `10.0.2.2:3000`.

Salin `collector.py`, `security.py`, dan `requirements.txt` ke `~/collector` di VM, atur `~/collector/.env`, lalu pasang dependensi:

```dotenv
BACKEND_URL=http://10.0.2.2:3000
SOURCE_ID=debian-vm            # ubuntu-web / ubuntu-db untuk VM Ubuntu
AGENT_TOKEN=<AGENT_TOKEN_DEBIAN dari be/.env>
INTERVAL_SECONDS=1
DISK_PATH=/
```

```bash
sudo apt update && sudo apt install -y python3-venv
cd ~/collector && python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
```

**Pasang sebagai service systemd** (hidup sendiri setelah reboot dan pulih bila proses berhenti). Dari laptop, di root repositori:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install-collector-service.ps1 -Target debian
powershell -ExecutionPolicy Bypass -File scripts\install-collector-service.ps1 -Target ubuntu-web
powershell -ExecutionPolicy Bypass -File scripts\install-collector-service.ps1 -Target ubuntu-db
```

Skrip menyalin collector terbaru, mengatur interval 1 detik, lalu memasang unit `dctv-collector` (`Restart=always`). Kata sandi SSH dan sudo diketik langsung di prompt dan tidak disimpan. Periksa dari VM dengan `curl http://10.0.2.2:3000/api/health` (respons sehat memuat `status: ok`) dan `journalctl -u dctv-collector -n 20`.

Collector juga mengirim snapshot keamanan read-only tiap 60 detik ke `POST /api/security`: layanan firewall, akses SSH/RDP, proteksi endpoint, serta login root dan autentikasi password SSH di Linux. Itu indikator terbatas dari konfigurasi yang dapat dibaca collector, bukan audit atau sertifikasi keamanan host.
</details>

<details>
<summary><b>Integrasi Proxmox dan VPS (read-only)</b></summary>

Atur `PVE_API_BASE_URL`, `PVE_NODE_NAME`, `PVE_TOKEN_ID`, `PVE_TOKEN_SECRET`, `HMON_API_BASE_URL`, dan `HMON_API_KEY` di `be/.env`, lalu mulai ulang backend. Backend hanya mengirim `GET`; gunakan token Proxmox dengan hak `PVEAuditor` saja. Base URL harus HTTPS tanpa path tambahan. Jangan memasukkan secret ke Git, browser, log, atau dokumen.

Backend mengambil node, VM/LXC, dan storage tiap 5 detik. CPU, RAM, disk, versi, kernel, load, dan kapasitas storage berasal dari API; RX/TX per guest dihitung dari selisih counter byte antar pembacaan (pembacaan awal dan counter yang reset tetap kosong). Suhu `/api2/json/thermal` milik host dan tidak diwariskan ke container. Keamanan yang tidak disediakan API ditandai belum tersedia. Status dan pemeriksaan baca-saja ada di **Konfigurasi > Integrasi**.
</details>

<details>
<summary><b>Registrasi sumber baru</b></summary>

Administrator membuka **Konfigurasi > Sumber > Tambah sumber**, mengisi nama, ID sumber (3 sampai 64 karakter huruf kecil, angka, atau tanda hubung), dan titik disk. Backend membuat token agen acak berformat `<id>.<rahasia>`, menyimpannya hanya sebagai hash bcrypt, dan menampilkannya **sekali**. Salin ke `collector/.env` (`SOURCE_ID`, `AGENT_TOKEN`). Token yang hilang tidak dapat ditampilkan lagi; daftarkan sumber dengan ID baru. Empat sumber awal tetap memakai token di `be/.env`.
</details>

<details>
<summary><b>Notifikasi alert (webhook)</b></summary>

Isi `ALERT_WEBHOOK_URL` di `be/.env` dengan URL Incoming Webhook Slack atau Discord (Discord: Pengaturan Channel > Integrasi > Webhook > Salin URL), lalu mulai ulang backend. Backend mengirim POST JSON (`text` dan `content`) saat alert baru dibuka atau berstatus kritis, termasuk saat alert kritis pulih. Kegagalan pengiriman hanya dicatat di log dan tidak mengganggu pemantauan. Kosongkan untuk menonaktifkan.
</details>

<details>
<summary><b>Cadangan dan pemulihan MySQL</b></summary>

```powershell
powershell -ExecutionPolicy Bypass -File scripts\backup-mysql.ps1
powershell -ExecutionPolicy Bypass -File scripts\restore-mysql.ps1 -File backups\<berkas>.sql
```

Restore memulihkan ke database uji `dctrafficview_restore_test`, membandingkan jumlah baris tiap tabel, lalu menghapus database uji itu. Memulihkan ke database proyek memerlukan `-TargetDb dctrafficview -Force`. Berkas backup berisi data metrik dan hash kata sandi pengguna: simpan di tempat aman. Folder `backups/` sudah diabaikan Git. Untuk server Linux tersedia `scripts/backup-mysql.sh` yang dapat dijadwalkan dengan cron.
</details>

---

## Navigasi dan halaman

- **Dashboard**: jumlah sumber aktif, terlambat, terputus, menunggu, dan alert aktif; kondisi infrastruktur; kesehatan pengumpulan.
- **Resources**: inventaris dengan pencarian dan filter; klik sumber untuk **Ringkasan**, **Grafik & Riwayat**, dan **Detail Teknis**. Kartu *Cakupan metrik* menunjukkan metrik apa yang dilaporkan sumber itu.
- **Alerts** dan **Events**: alert aktif dengan filter sumber dan tingkat; riwayat buka, ubah tingkat, dan pulih.
- **Reports**: bandingkan sumber, metrik, dan rentang sampai 30 hari; ekspor CSV atau Excel (maksimal 100 sumber). Sel kosong berarti metrik tidak tersedia.
- **Rack & Keamanan**: rack logis per sumber dan pemeriksaan keamanan read-only (bukan peta fisik).
- **Konfigurasi**: ambang CPU/RAM/disk, ambang kesegaran data, pengguna, sumber, integrasi, dan **Log Aktivitas** (administrator).

Grafik dapat dijeda dan memiliki tabel alternatif. NMS-lite ini tidak melakukan auto-discovery, probe ICMP/SNMP, pengukuran packet loss, inventaris router atau switch, maupun topologi otomatis.

<details>
<summary><b>API ringkas</b> (kecuali <code>/api/health</code>, <code>/api/metrics</code>, dan <code>/api/security</code>, semua memerlukan sesi login)</summary>

| Endpoint | Fungsi |
|---|---|
| `POST /api/metrics`, `POST /api/security` | Collector mengirim metrik dan snapshot keamanan (token agen) |
| `GET /api/health` | Pemeriksaan kesehatan backend |
| `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout` | Sesi login |
| `GET /api/overview`, `/api/sources`, `/api/sources/:id`, `/api/sources/:id/history` | Ringkasan, inventaris, detail, dan riwayat |
| `GET /api/alerts`, `GET /api/events` | Alert aktif dan riwayat event |
| `GET /api/reports/metrics.csv`, `/api/reports/metrics.xlsx` | Ekspor `?from=<ISO>&to=<ISO>&sourceIds=<id,id>` |
| `GET/PUT /api/settings/thresholds`, `/api/settings/status-thresholds` | Ambang metrik dan ambang kesegaran (ubah: administrator) |
| `POST /api/sources`, `GET /api/audit-log`, `/api/users`, `/api/racks`, `/api/integrations` | Registrasi sumber, log aktivitas, pengguna, rack, integrasi |

Socket.IO mengirim `alert:update` dan `event:new`.
</details>

---

## Tes dan build

```powershell
cd be;        npm test; npm run test:integration   # 39 unit dan 4 alur integrasi MySQL
cd ..\fe;     npm test; npm run build              # 26 tes dan build produksi
cd ..;        collector\.venv\Scripts\python.exe -m unittest discover -s collector/tests -p "test*.py"   # 13 tes
```

Tes integrasi memakai database sementara `dctv_*` yang dihapus setelah selesai. Hasil dan tabel waktu uji pada VM (sesi 30 menit, uji putus-pulih, uji reboot) ada di [DOKUMENTASI.md](DOKUMENTASI.md).

## Struktur repositori

```text
be/          backend Node.js (Express, Socket.IO, MySQL): src/, test/, .env.example
fe/          frontend React + Vite: src/pages, src/components, src/lib
collector/   collector Python (psutil), tests/, .env.example
scripts/     start/stop lokal, backup dan restore MySQL, pemasangan service collector di VM
docs/        tangkapan layar untuk README
```

## Data dan keamanan

- Sampel dikirim lewat HTTP POST dengan token agen; API dashboard dan Socket.IO memerlukan sesi login. Ada tiga peran (Administrator, Operator, Manajer); pengaturan hanya untuk Administrator.
- Kata sandi disimpan sebagai hash bcrypt. Sesi, token, dan kunci API dibaca backend dari `.env`; `.env` tidak boleh di-commit.
- Metrik, snapshot keamanan, dan event alert disimpan 30 hari dan dibersihkan otomatis saat server mulai serta tiap 24 jam.
- Snapshot keamanan yang kosong atau terlambat ditampilkan sebagai *belum diketahui*, bukan aman.
- Belum ada TLS: gunakan di jaringan lokal dan jangan publikasikan port backend ke internet.

## Dokumen lain

- [DOKUMENTASI.md](DOKUMENTASI.md): arsitektur, penyimpanan, hasil verifikasi, dan catatan pembaruan.
- [PANDUAN_MENJALANKAN.md](PANDUAN_MENJALANKAN.md) dan [PANDUAN_PENYELESAIAN_MANUAL.md](PANDUAN_PENYELESAIAN_MANUAL.md): operasional harian dan langkah yang memerlukan akses VM.
- [KANDIDAT_RILIS.md](KANDIDAT_RILIS.md), [CHECKLIST_UAT_WBS.md](CHECKLIST_UAT_WBS.md), dan [LAPORAN_VERIFIKASI_WBS_2026-11-05.md](LAPORAN_VERIFIKASI_WBS_2026-11-05.md): status rilis, checklist penerimaan K1–K4, dan verifikasi WBS.
