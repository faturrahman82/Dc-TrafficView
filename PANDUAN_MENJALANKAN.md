# Panduan Menyalakan DC-TrafficView

Panduan ini menjelaskan urutan menyalakan Laragon, backend, frontend, tiga VM, dan empat collector: laptop Windows, Debian, Ubuntu `server-web`, dan Ubuntu `server-db-baru`. Setelah setup awal, paket tidak perlu dipasang ulang setiap kali aplikasi dijalankan.

## Cara cepat: satu perintah (disarankan)

Setelah Laragon (MySQL) menyala, backend, collector laptop, dan frontend dapat dijalankan **tanpa jendela** dengan satu perintah. Tanpa jendela berarti tidak ada konsol yang bisa terklik: di Windows, mengklik atau menyeleksi teks di konsol PowerShell menjeda program di dalamnya sehingga data berhenti masuk.

```powershell
cd "D:\Semester\Semester 5\projekManajemen\Projek\Dc-TrafficView"
powershell -ExecutionPolicy Bypass -File scripts\start-local.ps1 -Frontend
```

- `-Restart` menghentikan yang sedang berjalan lalu memulai ulang (data semua sumber hilang sekitar 15 detik).
- Log ada di folder `logs\` (`backend.log`, `collector-laptop.log`, `frontend.log`, dan berkas `.err.log`-nya).
- Buka `http://localhost:5173` dan login.
- Hentikan semuanya: `powershell -ExecutionPolicy Bypass -File scripts\stop-local.ps1 -Frontend`.
- Tiga VM Linux tidak perlu dijalankan lewat skrip ini: collector-nya berjalan sebagai service systemd dan hidup sendiri bersama VM.
- Setelah laptop dinyalakan ulang, perintah di atas perlu dijalankan lagi; backend dan collector laptop tidak hidup otomatis.

Langkah manual di bawah tetap berlaku bila ingin menjalankan tiap bagian sendiri di jendela terpisah.

## Menyalakan untuk penggunaan harian

### 1. Jalankan MySQL Laragon

Buka Laragon dan klik **Start All** atau nyalakan MySQL jika belum aktif. Apache tidak diperlukan.

### 2. Jalankan backend

Buka PowerShell pertama:

```powershell
cd "D:\Semester\Semester 5\projekManajemen\Projek\Dc-TrafficView\be"
npm start
```

Tunggu sampai terminal menyatakan backend berjalan dan MySQL aktif. Backend mendengarkan pada port `3000`. Biarkan terminal terbuka. Gunakan `npm start` untuk menjalankan dashboard; `npm run dev` adalah mode pengembangan dan dapat memulai ulang backend saat berkas berubah.

### 3. Jalankan frontend

Buka PowerShell kedua:

```powershell
cd "D:\Semester\Semester 5\projekManajemen\Projek\Dc-TrafficView\fe"
npm run dev
```

Buka alamat Vite yang tampil di terminal, biasanya <http://127.0.0.1:5173>, lalu masuk menggunakan akun dashboard yang sudah dikonfigurasi.

Setelah login, buka **Dashboard** untuk seluruh sumber atau **Resources** untuk inventaris dan detail. Backend otomatis mengambil Proxmox dan VPS HMPS setiap 5 detik, tanpa collector tambahan di layanan tersebut. Konfigurasi API berada di `be/.env`; mulai ulang backend setelah perubahan. Metrik utama API disimpan 30 hari di MySQL; detail teknis dan sensor lain berupa snapshot terbaru. CT 102 disembunyikan.

### 4. Nyalakan VM satu per satu

Cara manual lewat VirtualBox:

1. Buka **Oracle VM VirtualBox Manager**.
2. Pilih `DC-TrafficView-VM` lalu klik **Start**. Tunggu sampai Debian selesai boot dan menampilkan prompt login atau layar desktop.
3. Kembali ke VirtualBox Manager. Pilih `server-web`, klik **Start**, lalu tunggu sampai Ubuntu selesai boot dan menampilkan prompt login.
4. Ulangi untuk `server-db-baru`. Tunggu sampai Ubuntu menampilkan prompt login.
5. Biarkan ketiga VM berstatus **Running**. Setelah sistem operasi siap, lanjutkan menjalankan collector melalui PowerShell pada langkah 6.

Jangan menyalakan tiga VM bersamaan. Status **Running** belum berarti Linux selesai boot. Jika layar berhenti di menu GRUB, pilih **Ubuntu** dengan tombol panah lalu tekan Enter. Jika boot membutuhkan waktu, tunggu sampai prompt login muncul sebelum menyalakan VM berikutnya.

Alternatif tanpa membuka VirtualBox Manager: jalankan VM dari PowerShell secara headless. VM akan berjalan tanpa jendela konsol. Jalankan setiap perintah secara berurutan dan tunggu VM selesai boot sebelum menjalankan perintah berikutnya:

```powershell
& "C:\Program Files\Oracle\VirtualBox\VBoxManage.exe" startvm "DC-TrafficView-VM" --type headless
```

Setelah Debian boot dan SSH siap, pastikan `TcpTestSucceeded : True`:

```powershell
Test-NetConnection 127.0.0.1 -Port 2222
```

Lalu jalankan VM Ubuntu Web:

```powershell
& "C:\Program Files\Oracle\VirtualBox\VBoxManage.exe" startvm "server-web" --type headless
```

Setelah Ubuntu Web boot dan SSH siap, pastikan `TcpTestSucceeded : True`:

```powershell
Test-NetConnection 192.168.56.103 -Port 22
```

Lalu jalankan Ubuntu Database:

```powershell
& "C:\Program Files\Oracle\VirtualBox\VBoxManage.exe" startvm "server-db-baru" --type headless
```

Setelah Ubuntu Database boot dan SSH siap, pastikan `TcpTestSucceeded : True`:

```powershell
Test-NetConnection 192.168.56.104 -Port 22
```

Jika VM berhenti di GRUB atau port SSH tidak siap setelah waktu tunggu, nyalakan/buka VM dari VirtualBox Manager agar konsolnya terlihat. Perintah headless hanya cocok jika konfigurasi boot otomatis berjalan.

VM yang digunakan:

- `DC-TrafficView-VM` — Debian
- `server-web` — Ubuntu Web
- `server-db-baru` — Ubuntu Database

Status **Running** di VirtualBox hanya berarti VM dinyalakan; Linux masih perlu menyelesaikan boot sampai prompt login dan layanan SSH siap. Dua VM Ubuntu masing-masing memakai 2 CPU virtual, Debian memakai 1 CPU virtual, sementara host Windows pernah terlihat memiliki 4 CPU. Jika semuanya boot bersamaan, CPU dan disk host bisa kewalahan. Nyalakan satu per satu dan tunggu prompt login; boot dapat memakan waktu beberapa menit tergantung beban laptop. Jika tetap lambat, matikan VM dengan aman lalu pertimbangkan mengurangi alokasi Ubuntu collector dari 2 CPU menjadi 1 melalui **Settings → System → Processor**. Ubah alokasi hanya saat VM mati. Tidak perlu menjalankan `apt update` atau memasang paket setiap kali menyalakan.

### 5. Jalankan collector laptop Windows

Buka PowerShell ketiga:

```powershell
cd "D:\Semester\Semester 5\projekManajemen\Projek\Dc-TrafficView"
.\collector\.venv\Scripts\python.exe .\collector\collector.py
```

Biarkan terminal terbuka. Pesan `Sampel tersimpan` berarti sampel laptop diterima backend.

### 6. Jalankan collector VM Linux dari PowerShell

Backend Windows harus menyala, VM harus selesai boot, SSH harus aktif, dan folder `~/collector` harus sudah disiapkan. Adapter 1 VM Linux memakai NAT agar collector mengirim ke host melalui `10.0.2.2`; Ubuntu menggunakan alamat Host-only untuk SSH.

Buka satu PowerShell untuk setiap VM Linux. Masukkan kata sandi VM saat diminta dan biarkan terminal tetap terbuka:

Debian (port forwarding SSH lokal 2222):

```powershell
ssh -t -p 2222 maul@127.0.0.1 "cd ~/collector && .venv/bin/python collector.py"
```

Ubuntu Web:

```powershell
ssh -t vboxuser@192.168.56.103 "cd ~/collector && .venv/bin/python collector.py"
```

Ubuntu Database:

```powershell
ssh -t vboxuser@192.168.56.104 "cd ~/collector && .venv/bin/python collector.py"
```

Periksa port SSH Ubuntu dari PowerShell Windows:

```powershell
Test-NetConnection 192.168.56.103 -Port 22
Test-NetConnection 192.168.56.104 -Port 22
```

`TcpTestSucceeded : True` berarti port SSH merespons. Jika `False`, buka konsol VM, tunggu sampai Linux selesai boot, lalu jalankan di dalam Ubuntu (bukan di PowerShell):

```bash
sudo systemctl enable --now ssh
```

Jika Ubuntu menjawab `Unit ssh.service could not be found`, pasang OpenSSH Server satu kali:

```bash
sudo apt update
sudo apt install -y openssh-server
sudo systemctl enable --now ssh
ip -br addr
```

Gunakan alamat Host-only yang muncul dari `ip -br addr`. Jangan membuka SSH atau port backend ke internet publik.

Setiap VM harus memiliki konfigurasi pribadi di `~/collector/.env`: `SOURCE_ID`, `AGENT_TOKEN`, `BACKEND_URL=http://10.0.2.2:3000`, `INTERVAL_SECONDS`, dan `DISK_PATH=/`. Identitasnya adalah `debian-vm`, `ubuntu-web`, dan `ubuntu-db`. Token Debian harus sama dengan `AGENT_TOKEN_DEBIAN` di `be/.env`. Jangan menyalin token ke chat atau dokumentasi.

Pesan collector `Sampel tersimpan` menandakan metrik diterima. Linux memerlukan dua pembacaan counter sebelum RX/TX tersedia, sehingga sampel pertama bisa belum berisi trafik. `HTTP 401` berarti token tidak cocok; `Connection refused` berarti backend belum berjalan atau belum dapat dijangkau VM.

## Setup awal collector VM (hanya sekali)

Bagian ini hanya diperlukan jika folder atau virtual environment collector belum ada. Salin `collector.py`, `security.py`, `requirements.txt`, dan `.env` khusus sumber ke `~/collector`, kemudian jalankan di VM:

```bash
sudo apt update
sudo apt install -y python3-venv
cd ~/collector
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
```

Perintah SSH di atas menjalankan collector di foreground. Menutup terminal atau menekan Ctrl+C akan menghentikannya. Untuk menjalankan collector di latar belakang setelah setup dan verifikasi:

```bash
cd ~/collector
nohup .venv/bin/python collector.py > collector.log 2>&1 < /dev/null &
```

Collector latar belakang perlu dinyalakan kembali setelah VM reboot. Untuk menghentikannya, cari PID lalu hentikan prosesnya:

```bash
pgrep -af '[p]ython collector.py'
kill <PID>
```

## Memastikan dashboard menerima metrik

- Pastikan MySQL Laragon, backend, frontend, dan collector sumber berjalan.
- Health check backend dari PowerShell:

  ```powershell
  Invoke-RestMethod http://127.0.0.1:3000/api/health
  ```

  Respons sehat memuat `status: ok` dan `database: ok`.
- Halaman **Ringkasan** memuat laptop, Debian, Ubuntu Web, dan Ubuntu Database sebagai sumber terpisah. Empat sumber berstatus aktif berarti semua collector telah mengirim sampel baru.
- Nilai metrik lama dapat tetap terlihat saat sumber terputus. Periksa waktu **Terakhir diterima** untuk membedakan sampel lama dari data live.
- **Rack & Keamanan** menampilkan satu rack logis per sumber, OS, dan pemeriksaan keamanan. “Belum diketahui” berarti pemeriksaan belum melaporkan hasil.
- Status aktif berarti sampel diterima dalam 15 detik terakhir; terlambat setelah 15 detik dan terputus setelah 30 detik. Sumber yang belum pernah mengirim ditandai belum ada data.

## Menggunakan halaman NMS-lite

- **Ringkasan** menunjukkan jumlah sumber menurut status dan alert aktif.
- **Sumber** menampilkan inventaris yang dapat difilter menurut OS atau status.
- **Resources** membandingkan CPU, RAM, disk, dan RX/TX aktual dari semua sumber. Suhu prosesor laptop bersifat opsional dan tampil jika LibreHardwareMonitor berjalan; suhu VM dan statistik port belum dikumpulkan.
- **Alerts** menampilkan ambang CPU/RAM/disk dari **Konfigurasi** dan sumber yang tidak mengirim lebih dari 30 detik.
- **Events** mencatat waktu alert dibuka, berubah tingkat, atau pulih.
- **Laporan** menampilkan grafik, tabel, dan CSV untuk rentang maksimal 30 hari. Periode tanpa sampel tetap menjadi celah.
- **Rack & Keamanan** menampilkan rack logis dan snapshot pemeriksaan terbatas dari collector; ini bukan peta fisik atau audit keamanan menyeluruh.

## Menghentikan aplikasi

Di terminal collector Windows, backend, dan frontend, tekan **Ctrl+C**. Untuk collector Linux foreground, tekan **Ctrl+C** pada terminal PowerShell yang menjalankan SSH. Jika collector berjalan di latar belakang, gunakan langkah `pgrep` dan `kill` di atas. Matikan VM melalui sistem operasi tamu:

```bash
sudo poweroff
```

Setelah backend berhenti, MySQL Laragon boleh dihentikan melalui tombol **Stop**. Menghentikan layanan tidak menghapus file proyek atau riwayat sampel di database proyek.

## Catatan keamanan

- Jangan membagikan isi file `.env`; berkas itu berisi kata sandi dan token agen.
- Port backend hanya dibuka untuk subnet NAT VirtualBox pada jaringan pengembangan. Jangan publikasikan ke internet.
- Database teman `db_datacenter/tbl_traffic` terpisah dan bukan database yang digunakan DC-TrafficView.

## Sensor suhu laptop Windows (opsional)

1. Jalankan LibreHardwareMonitor. Jika sensor hardware tidak muncul, coba jalankan sebagai Administrator.
2. Buka **Options → Remote Web Server**, pilih `127.0.0.1` dan port `8085`, lalu pilih **Run**. Pastikan `http://127.0.0.1:8085/data.json` terbuka di browser laptop.
3. Pada `collector/.env` laptop, atur `LHM_URL=http://127.0.0.1:8085/data.json`, lalu mulai ulang collector Windows.
4. Suhu prosesor dan nama sensor akan muncul jika sensor melaporkan nilai. Suhu tidak tersedia untuk VM dan fitur ini membaca suhu prosesor, bukan kecepatan kipas (RPM).

Biarkan server LibreHardwareMonitor hanya terikat ke `127.0.0.1`; jangan membukanya ke jaringan.
## Integrasi eksternal dan navigasi baru

Delapan sumber terlihat: Windows, Debian, Ubuntu Web, Ubuntu Database, Proxmox home, CT 101, CT 103, VPS HMPS. Sumber lokal yang belum dinyalakan tetap terlihat dengan status sebenarnya. Socket.IO terhubung tidak berarti semua perangkat aktif.

Buka **Resources**, cari sumber atau filter penyedia/OS/status. Klik nama untuk tab Ringkasan, Grafik & Riwayat, Detail Teknis. Gunakan pilihan metrik/waktu, tabel pengukuran, dan jeda grafik. Reports memakai seluruh sumber; CSV mengikuti agregasi grafik dan sel kosong berarti metrik tidak tersedia. Suhu Proxmox hanya milik host.

Menu: Dashboard, Resources, Alerts, Events, Reports, Rack & Keamanan, Konfigurasi. Tautan lama dialihkan otomatis. **Konfigurasi > Integrasi** menyediakan pemeriksaan koneksi baca-saja untuk administrator. Keamanan yang tidak disediakan API ditandai Belum tersedia.

Kunci dan alamat API disimpan di `be/.env`. Backend memerlukan internet. Jika API gagal, waktu sukses terakhir tidak berubah. Setelah restart, riwayat tetap di MySQL dan pengambilan API dilanjutkan otomatis. Riwayat sebelum penyimpanan API diaktifkan tidak dibuat ulang.

## Port 3000 sedang digunakan (EADDRINUSE)

Jangan jalankan dua backend. Cari terminal backend lama, tekan Ctrl+C, lalu jalankan `npm start` satu kali dari folder `be`. Bila terminal tidak ditemukan, identifikasi proses melalui PowerShell:

```powershell
Get-NetTCPConnection -LocalPort 3000 -State Listen | Select-Object OwningProcess
Get-CimInstance Win32_Process -Filter "ProcessId = <PID>" | Select-Object ProcessId, CommandLine
```

Ganti `<PID>` dengan angka hasil pemeriksaan. Hentikan hanya proses yang dipastikan merupakan backend proyek ini, lalu jalankan kembali. Jangan menghentikan semua proses Node. MySQL Laragon tetap memakai `dctrafficview`; database teman tidak diubah.
