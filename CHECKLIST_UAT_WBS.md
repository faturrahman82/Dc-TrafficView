# Checklist Uji Penerimaan K1–K4

Lembar ini membantu kelompok merekam uji penerimaan formal yang belum selesai. Hasil unit test atau integrasi otomatis bukan tanda tangan penerimaan pengguna. Simpan tangkapan layar/log yang mendukung setiap hasil dan isi identitas penguji.

## Kondisi awal yang terukur

Pada 5 November 2026, login dan API laporan berhasil, empat sumber terdaftar serta mengirim CPU/RAM/disk. Dari pemeriksaan lima menit pada MySQL:

| Sumber | Sampel | Interval rata-rata | Interval terpanjang | RX/TX |
| --- | ---: | ---: | ---: | --- |
| Laptop Windows | 290 | 1.025 ms | 2.905 ms | Ada |
| VM Debian | 60 | 5.000 ms | 5.001 ms | Belum ada |
| Ubuntu Web | 60 | 5.000 ms | 5.007 ms | Ada |
| Ubuntu Database | 60 | 5.000 ms | 6.488 ms | Ada |

Seluruh sampel pada rentang tersebut diterima backend dalam waktu kurang dari 3 detik. Ini pengukuran lima menit, bukan uji K3 30 menit. Tiga VM perlu interval satu detik dan Debian perlu mengirim field RX/TX sebelum hasil dapat mendukung target lengkap.

## K1 — Sumber dan nilai benar-benar aktual

**Kriteria:** metrik berasal dari sumber aktual yang disetujui dan tidak menggunakan generator angka.

| Langkah | Hasil yang harus dicatat |
| --- | --- |
| Pastikan hostname/OS pada kartu cocok dengan laptop atau VM yang diuji. | ID sumber, hostname, OS, dan tangkapan layar. |
| Ubah aktivitas secara wajar (misalnya jalankan proses CPU atau unduh berkas kecil), lalu amati nilai berubah dan kembali. | Waktu mulai/selesai, metrik sebelum/sesudah, dan log collector. Jangan membuat angka manual. |
| Pastikan nilai yang sama dapat ditemukan di API/riwayat tersimpan. | Timestamp sampel dan baris riwayat yang cocok. |

**Bukti teknis yang sudah ada:** empat sumber berstatus terbaru, OS/hostname diterima, sampel aktual masuk ke riwayat. **Masih perlu:** demonstrasi aktivitas dan pencocokan bukti yang disaksikan penguji.

## K2 — Definisi, satuan, dan konsistensi aliran

**Kriteria:** definisi dan nilai sesuai sumber; cocokkan 20 sampel bertimestamp sama pada agen, database, dan tampilan. Perbedaan hanya pembulatan yang dapat dijelaskan.

| Langkah | Hasil yang harus dicatat |
| --- | --- |
| Pilih sumber dan satu rentang 20 sampel berurutan. | Source ID, timestamp awal/akhir, dan 20 ID/timestamp sampel. |
| Bandingkan CPU, byte RAM, byte disk, serta RX/TX bila dikirim antara sumber/agent dan MySQL. | Nilai mentah, satuan, selisih, dan alasan pembulatan. |
| Bandingkan nilai/timestamp yang sama pada halaman dashboard atau laporan. | Bukti halaman dan daftar selisih. Null harus tetap null. |

**Bukti otomatis yang sudah ada:** test validasi payload dan pengambilan riwayat/CSV lulus; riwayat aktual empat sumber dan CSV empat sumber berhasil. **Masih perlu:** pencocokan manual 20 sampel lintas agen, database, dan browser.

## K3 — Ketepatan waktu dan kelengkapan 30 menit

**Kriteria:** target satu sampel per detik; dalam sesi 30 menit sedikitnya 95% sampel terjadwal muncul dalam 3 detik. Untuk 1.800 sampel terjadwal, minimal 1.710 harus tepat waktu. Sampel hilang, tidak valid, atau terlambat tetap masuk penyebut.

1. Samakan jam host dan VM; catat zona waktu dan waktu mulai UTC.
2. Atur collector yang diuji ke `INTERVAL_SECONDS=1`. Catat konfigurasi tanpa menuliskan token.
3. Jalankan satu sesi 30 menit. Simpan log agent serta waktu mulai dan selesai.
4. Hitung per sumber jumlah terjadwal (1.800), jumlah tersimpan, jumlah diterima dengan `received_at - sampled_at <= 3 detik`, sampel hilang/tidak valid/terlambat, dan persentase tepat waktu.
5. Nyatakan lulus hanya jika jumlah tepat waktu minimal 1.710 dari 1.800 dan bukti clock/log tersedia.

**Status pemeriksaan saat ini:** belum lulus/dibuktikan. Dalam lima menit terakhir laptop rata-rata mengirim tiap 1,025 detik, sedangkan ketiga VM tiap 5 detik. Masing-masing VM belum memenuhi interval satu detik dan pengukuran 30 menit belum dilakukan.

## K4 — Riwayat, retensi, data stale, dan gangguan

**Kriteria:** rentang dan ringkasan riwayat benar, retensi berjalan, data lama tidak disajikan sebagai baru. Saat agent dihentikan, data berumur lebih dari 5 detik ditandai dan celah tetap terlihat.

| Uji | Hasil yang harus dicatat |
| --- | --- |
| Pilih rentang riwayat valid dan pastikan hanya sampel pada rentang tampil. | Parameter rentang, jumlah baris API, tabel/grafik/CSV. |
| Hentikan satu collector, tunggu melewati batas yang disetujui, lalu buka Ringkasan, Riwayat, dan CSV. | Waktu stop, waktu status berubah, timestamp sampel terakhir, serta bukti celah tanpa nilai buatan. |
| Jalankan kembali collector dan pastikan status pulih tanpa mengubah timestamp sampel lama. | Waktu pulih dan event status. |
| Uji kebijakan retensi 30 hari dengan database tes, bukan menghapus riwayat proyek. | Sampel uji lama terhapus; sampel yang masih dalam retensi tetap ada. |

**Keputusan K4 (6 November 2026):** implementasi diselaraskan dengan laporan proyek. Batas aktif default kini **5 detik**: sampel lebih tua dari 5 detik ditandai terlambat, dan lebih tua dari 30 detik ditandai terputus (membuka alert). Kedua batas dapat diubah administrator di **Konfigurasi > Ambang > Ambang kesegaran data** tanpa mengedit kode atau memulai ulang backend; setiap perubahan tercatat di Log Aktivitas. Dengan interval collector 5 detik, VM akan sesekali tampak terlambat; gunakan `INTERVAL_SECONDS=1` (lihat [PANDUAN_PENYELESAIAN_MANUAL.md](PANDUAN_PENYELESAIAN_MANUAL.md)) agar status tetap aktif. Penerapan teknis selesai dan teruji otomatis; uji penerimaan formal K4 tetap dijalankan dan ditandatangani kelompok.

## Catatan hasil pengujian kelompok

| Kriteria | Sumber | Tanggal/waktu (UTC) | Penguji | Hasil (Lulus/Gagal/Belum) | Bukti | Temuan dan retest |
| --- | --- | --- | --- | --- | --- | --- |
| K1 |  |  |  | Belum |  |  |
| K2 |  |  |  | Belum |  |  |
| K3 |  |  |  | Belum |  |  |
| K4 |  |  |  | Belum |  |  |

## Aturan pelaporan

- Persentase WBS 6.1–6.6 baru dapat dinaikkan setelah hasil formal K1–K4, uji putus-pulih, dan uji beban sesuai kriteria tercatat.
- Jangan gunakan pengukuran lima menit sebagai bukti K3 30 menit.
- Jangan ubah data lama, menghapus data proyek, atau mengisi celah dengan nilai perkiraan untuk memperoleh hasil lulus.
- Hentikan penggunaan token/kredensial publik; simpan berkas bukti tanpa `.env` atau password.
