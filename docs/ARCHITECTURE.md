# Arsitektur

```
HP atau laptop (GitHub Pages / APK)
   |  HTTPS, JSON, token sesi
Apps Script (berjalan sebagai akun SUSTER)
   |-- SUSTER_DB           konfigurasi, akun, metadata foto, log
   |-- Spreadsheet survei  sumber objek dan catatan hasil, satu per kegiatan
   |-- Google Drive        file original dan geotagged
   '-- Maps geocoder       koordinat menjadi alamat
```

## Backend

| File | Tugas |
|---|---|
| `Api.js` | Pintu masuk, daftar aksi, format error |
| `Auth.js` | Login Google, sesi, peran, akses project |
| `Db.js` | Tabel, lock, log aktivitas |
| `Schema.js` | Deteksi header, pemetaan, perubahan struktur, daftar objek |
| `Projects.js` | Kegiatan, validasi konfigurasi, anggota |
| `Tags.js` | Template tag dan nomor urut |
| `Survey.js` | Objek, kunci pekerjaan, tag, foto |
| `Drive.js` | Folder dan file |
| `Sync.js` | Penulisan ke spreadsheet dan percobaan ulang |
| `Reports.js` | Dashboard, monitoring, log |

## Keputusan penting

- **Kolom dicari dari nama header, baris dicari dari ID objek.** Menggeser kolom atau mengurutkan baris tidak membuat hasil tertulis di tempat yang salah. Bila kolom yang dipetakan hilang, pembacaan berhenti sampai admin memvalidasi.
- **ID foto dibuat di HP** dan dipakai sebagai kunci idempotensi. Kiriman ulang menemukan data dan file yang sama.
- **Watermark dicetak saat unggah**, setelah server memberi tag dan alamat resmi. Karena itu foto offline tetap mendapat tag yang benar.
- **Satu lock untuk semua penulisan database**, termasuk nomor urut. Unggahan file ke Drive berjalan di luar lock.

## Status foto

`queued` dan `failed` hanya ada di HP. Di server: `uploading`, `drive_uploaded`, `spreadsheet_pending`, `completed`, `void`.

## Batas yang diketahui

- Apps Script menjalankan paling banyak sekitar 30 permintaan bersamaan dan membatasi durasi harian. Cocok untuk puluhan petugas, bukan ribuan.
- Tabel dibaca utuh tiap permintaan. Pindahkan `Db.js` ke PostgreSQL bila foto melewati sekitar 20.000.
