# Rencana Proyek SUSTER

**SUSTER (Survei Sistematis Terintegrasi)**: satu aplikasi untuk banyak kegiatan survei dengan spreadsheet, kategori foto, tag, dan folder Drive yang berbeda-beda.

## Hasil audit

Repository kosong, jadi tidak ada kode lama yang perlu dipertahankan.

## Keputusan platform

| Bagian | Pilihan | Alasan |
|---|---|---|
| Backend | Google Apps Script | Diminta pemilik proyek. Akses Sheets, Drive, dan geocoder tersedia tanpa server dan tanpa menyimpan refresh token. |
| Database internal | Spreadsheet privat `SUSTER_DB` | Hanya dibuka oleh backend. Tidak butuh layanan tambahan. |
| Web dan PWA | HTML, CSS, JavaScript modul di GitHub Pages | Kamera dan GPS tidak berjalan andal di dalam iframe Apps Script, jadi antarmuka harus di domain sendiri. |
| Android | Trusted Web Activity | Login Google ditolak di WebView biasa, sedangkan TWA memakai Chrome. |

Next.js dan Supabase di prompt awal bersifat rekomendasi. Keduanya tidak dipakai karena permintaan terakhir adalah Apps Script dan GitHub.

## Fase

1. Fondasi: identitas, login Google, peran, project
2. Mesin spreadsheet dinamis
3. Konfigurasi survei: objek, tugas, foto, tag, nomor urut
4. Geotagging: kamera, GPS, alamat, watermark
5. Google Drive: Drive admin dan Drive petugas
6. Sinkronisasi ke spreadsheet
7. Monitoring, galeri, peta, log
8. Pengujian dan deployment

Status tiap pengujian dicatat di [TESTING.md](TESTING.md).
