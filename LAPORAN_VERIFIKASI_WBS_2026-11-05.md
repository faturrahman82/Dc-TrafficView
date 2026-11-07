# Laporan Verifikasi Progres WBS — DC-TrafficView

**Tanggal verifikasi:** 5 November 2026  
**Lingkungan:** Windows 11, MySQL Laragon, VirtualBox Debian 13 dan dua Ubuntu 22.04.5  
**Status:** hasil teknis yang dapat dibuktikan; belum merupakan persetujuan UAT kelompok.

## Ringkasan hasil

Backend dan MySQL Laragon sehat. Login dashboard berhasil. API menampilkan 4 dari 4 sumber terbaru: laptop Windows, VM Debian, Ubuntu Server Web, dan Ubuntu Server Database. Seluruh sumber mengirim CPU, RAM, dan disk; RX/TX tersedia dari Windows dan kedua Ubuntu, tetapi belum dari Debian. Suhu CPU laptop terbaca melalui LibreHardwareMonitor.

Tes terakhir lulus: backend unit **13/13**, backend integrasi MySQL **1/1**, frontend **20/20 pada 11 berkas**, collector **12/12**, dan build Vite **berhasil** (2.465 modul). Ekspor CSV empat sumber dan API riwayat berhasil.

## Usulan realisasi WBS yang ditinjau

| WBS | Sebelum | Usulan per 5 Nov | Bukti terbaru | Sisa sebelum 100% |
| --- | ---: | ---: | --- | --- |
| 4.1–4.3 — Collector dan trafik | 90% | **90%** | Keempat sumber aktif dan CPU/RAM/disk tersedia. RX/TX aktual ada pada Windows dan Ubuntu Web/Database. | Perbarui collector Debian agar RX/TX masuk; cocokkan sampel pada semua sumber dan simpan bukti uji agen. |
| 4.8 — Grafik dan riwayat | 90% | **95%** | Tes frontend grafik/laporan lulus; API riwayat empat sumber, CSV empat sumber, blank field/celah, filter sumber dan rentang telah diperiksa. | Pemeriksaan visual manual pada browser dan retest tampilan setelah perubahan terakhir. |
| 6.1–6.6 — Uji K1–K4, gangguan, stale/kosong | 75% | **75%** | Regresi otomatis lulus; riwayat/CSV konsisten; lima menit pengukuran menunjukkan seluruh sampel diterima <3 detik. | K3 belum lulus: tiga VM mengirim tiap 5 detik dan belum ada sesi 30 menit. UAT K1–K4 formal belum dicatat. K4 ambang 5 detik di dokumen berbeda dari status app 15/30 detik. |
| 6.7–6.9 — Keamanan, stabilisasi, pengguna | 60% | **60%** | Autentikasi, token agen, endpoint terlindungi, validasi dan snapshot terbatas telah diuji otomatis. | Tinjauan akhir admin/root, tinjauan keamanan menyeluruh, dan uji pengguna kelompok belum dilakukan. HTTP lab masih tanpa TLS. |
| 7.1–7.7 — Perbaikan, regresi, kandidat rilis | 60% | **80%** | Regresi terbaru lulus; build berhasil; snapshot kandidat teknis disiapkan bersama panduan dan daftar batasan. | Tutup RX/TX Debian, luluskan K1–K4/UAT, lakukan pemeriksaan visual, retest temuan, lalu terbitkan kandidat final yang disetujui kelompok. |

Angka usulan bukan perubahan di Google Sheets. Kelompok perlu meninjau bukti dan memasukkan angka ke kolom realisasi manual. Jangan menaikkan baris yang memerlukan bukti yang masih tertunda.

## Pengukuran sumber dan ekspor

Rentang lima menit terbaru dari MySQL:

| Sumber | Jumlah sampel | Interval rata-rata | Terlama | Diterima ≤3 detik | RX/TX |
| --- | ---: | ---: | ---: | ---: | --- |
| windows-laptop | 290 | 1.025 ms | 2.905 ms | 290/290 | Tersedia |
| debian-vm | 60 | 5.000 ms | 5.001 ms | 60/60 | Belum tersedia |
| ubuntu-web | 60 | 5.000 ms | 5.007 ms | 60/60 | Tersedia |
| ubuntu-db | 60 | 5.000 ms | 6.488 ms | 60/60 | Tersedia |

Ekspor CSV 5 menit menghasilkan HTTP 200, header `text/csv`, seluruh 4 ID sumber, dan 248 baris data (249 termasuk header). Field tanpa data dibiarkan kosong. Bukti ini tidak menggantikan target K3 berupa 1.800 sampel per sumber selama 30 menit dengan minimal 1.710 diterima dalam tiga detik.

Pada pemeriksaan langsung berikutnya, keempat sumber tetap terbaru. CPU laptop melewati ambang dan backend merekam alert serta event pemulihan ketika beban turun; saat pemeriksaan pukul 07:56 UTC ada satu alert CPU Windows aktif. Ini perilaku peringatan berdasarkan metrik aktual.

## Hasil regresi

| Bagian | Hasil |
| --- | --- |
| Backend unit | 13 lulus, 0 gagal |
| Backend integrasi MySQL | 1 alur lulus, menggunakan database tes sementara terpisah |
| Frontend | 20 lulus pada 11 berkas, 0 gagal |
| Collector Python | 12 lulus, 0 gagal |
| Build frontend | Lulus; 2.465 modul diproses |
| Overview API baca-saja terdahulu | 25/25 HTTP 200 pada concurrency 5; p50 222,6 ms, p95 272,2 ms, maksimum 276,7 ms |

Uji beban di atas ringan dan bukan uji kapasitas produksi. Pemeriksaan visual browser belum dilakukan pada sesi ini.

## Penghambat yang perlu ditutup

1. **RX/TX Debian:** source aktif tetapi 0 titik trafik dalam riwayat lima menit; collector Debian perlu disegarkan dengan versi terkini dan tokennya diverifikasi.
2. **K3:** interval tiga VM lima detik; ubah ke satu detik jika dikonfirmasi sesuai spesifikasi, lalu jalankan sesi 30 menit lengkap dan hitung sampel hilang/terlambat.
3. **K4:** dokumen mensyaratkan data berumur >5 detik ditandai, sedangkan aplikasi menandai terlambat setelah 15 detik. Kelompok harus menetapkan definisi final sebelum implementasi atau klaim lulus.
4. **UAT dan pengguna:** penguji kelompok perlu menandatangani hasil K1–K4 dan uji pengguna; checklist tersedia di `CHECKLIST_UAT_WBS.md`.
5. **Keamanan akhir:** lakukan pemeriksaan admin/root yang disetujui, termasuk konfigurasi SSH efektif dan hak akses. Jangan membuka port dashboard ke internet.
6. **Rilis:** visual check dan retest temuan harus lulus sebelum kandidat teknis disebut rilis final. VPS sewaan belum dibeli; HTTPS/backup/deployment tetap di luar bukti lokal ini.

## Dokumen pendukung

- `DOKUMENTASI.md` — arsitektur, pengujian, data aktual, dan batasan.
- `PANDUAN_MENJALANKAN.md` — cara menyalakan Laragon, aplikasi, dan tiga VM.
- `CHECKLIST_UAT_WBS.md` — lembar uji penerimaan K1–K4 untuk kelompok.
- `release/DC-TrafficView-technical-rc-2026-11-05.zip` — snapshot source kandidat teknis tanpa `.env`, `node_modules`, atau `.venv`.
