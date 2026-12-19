# Panduan Admin

## Menyiapkan kegiatan

1. **Manajemen survei**: buat kegiatan.
2. **Spreadsheet**: bagikan spreadsheet sebagai Editor ke akun yang tertulis di halaman itu, tempel URL-nya, pilih worksheet, lalu periksa pemetaan kolom. Kolom ID harus unik dan tidak berubah.
3. **Kategori foto**: tentukan foto wajib dan opsional, jumlah, petunjuk, dan izin galeri.
4. **Tag dan nomor urut**: buat field, lalu susun format seperti `{{desa}}-{{nomor_urut}}`. Pilih gabungan yang nomornya dihitung terpisah.
5. **Watermark dan GPS**: pilih isi watermark dan batas akurasi.
6. **Google Drive**: pilih Drive admin atau Drive petugas dan susunan folder.
7. **Sinkronisasi**: pilih cara pencatatan, lalu tekan **Buat worksheet** atau **Tambah kolom**.
8. **Pengguna dan tugas**: tambahkan email petugas dan objek tugasnya.
9. Kembali ke **Manajemen survei** dan tekan **Aktifkan**.

## Bila ada masalah

| Pesan | Tindakan |
|---|---|
| Kolom yang dipetakan tidak ditemukan | Kembalikan nama kolom, atau petakan ulang di menu Spreadsheet |
| ID kembar atau kosong | Perbaiki di spreadsheet. Objek itu tidak bisa disurvei sampai ID-nya unik |
| Sel sudah berisi data lain | Pindahkan isi sel itu, lalu tekan Coba lagi di Sinkronisasi |
| Objek sedang dikerjakan petugas lain | Buka objek dan tekan Lepas kunci. Kunci juga lepas sendiri setelah 8 jam |
| Kuota Google Drive habis | Kosongkan Drive, lalu minta petugas menekan Coba lagi |

Mengganti spreadsheet atau kolom ID ditolak bila kegiatan sudah punya foto. Buat kegiatan baru supaya foto tidak tertukar.

Hanya Super Admin yang dapat mengangkat Admin Survei dan menonaktifkan akun.
