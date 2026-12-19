# Integrasi Google

## Akun dan izin

| Kebutuhan | Cara | Izin |
|---|---|---|
| Login pengguna | Google Identity Services | Nama, email, foto profil |
| Spreadsheet dan Drive admin | Apps Script sebagai akun SUSTER | `spreadsheets`, `drive`, disetujui sekali oleh pemilik akun |
| Drive petugas | Persetujuan petugas di browser | `drive.file`, hanya file buatan SUSTER |

Admin membagikan spreadsheet sebagai Editor ke akun SUSTER. Spreadsheet dan foto tidak pernah dibuka untuk umum.

## Membuat OAuth client ID

1. Buka [Google Cloud Console](https://console.cloud.google.com/) dengan akun SUSTER dan buat project, misalnya `SUSTER`.
2. Di **Google Auth Platform**, isi nama aplikasi `SUSTER` dan email dukungan, lalu pilih audiens **External**.
3. Di **Clients**, buat client jenis **Web application**.
4. Pada **Authorized JavaScript origins**, isi `https://NAMA.github.io` tanpa nama repository dan tanpa garis miring. Tambahkan `http://localhost:4173` bila ingin mencoba lokal.
5. **Authorized redirect URI** tidak diperlukan karena login memakai jendela popup.
6. Salin client ID ke `.env`. Client secret tidak dipakai, jadi jangan disimpan di mana pun.
7. Di **Branding**, isi alamat beranda dan `privasi.html`, karena tombol berikutnya terkunci tanpa keduanya. Lalu di **Audience**, tekan **Publish app** supaya semua petugas bisa login. Izin login dasar tidak memerlukan verifikasi Google.

## Bila memakai mode Drive petugas

Aktifkan **Google Drive API** di project yang sama dan tambahkan izin `drive.file` di **Data Access**. Persetujuan berlaku sekitar satu jam, lalu petugas menekan Hubungkan Google Drive lagi.

Google Sheets API tidak perlu diaktifkan karena spreadsheet dibuka lewat Apps Script.
