# Pengujian

`npm test` menjalankan 20 tes backend dengan layanan Google tiruan. Kolom hasil di bawah membedakan simulasi dari layanan Google asli.

| No | Skenario | Simulasi | Google asli |
|---|---|---|---|
| 1 | Login Google | Lulus | Lulus, 19 Desember 2026 |
| 2, 3, 4 | Buat kegiatan, hubungkan spreadsheet, deteksi header | Lulus | Belum |
| 5, 6, 20 | Dua kegiatan dengan kolom berbeda, ganti spreadsheet | Lulus | Belum |
| 7, 8 | Kategori foto dan format tag | Lulus | Belum |
| 9 | Nomor urut tidak ganda | Lulus, lock diuji berurutan | Belum dengan dua HP bersamaan |
| 10 | Kamera | Lulus dengan gambar tiruan | Belum di HP |
| 11 | Koordinat dan alamat | Lulus dengan data tiruan | Belum |
| 12, 13, 14 | Watermark tanpa tanggal, original bersih, geotagged dibuat | Lulus | Belum di HP |
| 15, 16 | Masuk Drive dan tercatat di spreadsheet | Lulus | Belum |
| 17 | Percobaan ulang | Lulus | Belum |
| 18 | Tanpa akses tidak melihat kegiatan | Lulus | Belum |
| 19 | Tampilan 375 px dan 1280 px | Lulus | Belum di HP |

Di luar daftar: foto saat offline terkirim setelah online, dan aplikasi terbuka tanpa server. Mode Drive petugas hanya diuji di sisi backend.

Versi online, 19 Desember 2026: `setup` selesai di akun SUSTER, backend menjawab dan menolak token palsu, tombol login Google tampil di web, dan APK berhasil dibangun. Login Super Admin dengan akun Google asli berhasil menurut pengguna.
