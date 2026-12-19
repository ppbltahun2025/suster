# Deployment

## 1. Backend Apps Script

```
clasp login
clasp create-script --title SUSTER --type standalone --rootDir backend
clasp push --force
clasp create-deployment --description "SUSTER"
```

`clasp create-script` dapat mengganti `backend/appsscript.json`. Kembalikan dengan `git checkout backend/appsscript.json` sebelum push.

Buka proyek di editor Apps Script, pilih fungsi `setup`, tekan **Run**, dan setujui izin. Fungsi ini membuat `SUSTER_DB`, menjadikan akun tersebut Super Admin, dan memasang percobaan ulang tiap 10 menit.

## 2. GitHub Pages

1. Buat repository `suster` dan push branch `main`.
2. Push ke `main`. Workflow menjalankan tes, lalu menerbitkan folder `web/` ke branch `gh-pages`. Bila halaman belum aktif, di **Settings > Pages** pilih **Deploy from a branch**, branch `gh-pages`, folder `/ (root)`.
3. Jalankan ulang workflow **Uji dan terbitkan web**.

GitHub Pages pada akun gratis membutuhkan repository publik. Repository ini tidak berisi rahasia.

## 3. Hubungkan semuanya

1. Buat client ID sesuai [GOOGLE_INTEGRATION](GOOGLE_INTEGRATION.md).
2. Salin `.env.example` menjadi `.env` dan isi ketiga nilainya.
3. Jalankan `npm run configure`.
4. Perbarui backend, lalu commit dan push supaya web dan APK dibangun ulang:

```
clasp push --force
clasp update-deployment ID_DEPLOYMENT
```

Memakai `update-deployment` menjaga URL backend tetap sama.

## 4. Android

Workflow **Bangun APK Android** menaruh `SUSTER.apk` di halaman **Releases**. HP harus punya Chrome.

- APK memakai kunci debug yang berganti tiap build, jadi memasang versi baru perlu menghapus versi lama. Isi aplikasi diperbarui dari web tanpa memasang ulang. Untuk Play Store dibutuhkan kunci rilis tetap.
- Bilah alamat Chrome tetap terlihat sampai `https://NAMA.github.io/.well-known/assetlinks.json` berisi sidik jari kunci rilis. File itu harus berada di repository `NAMA.github.io`.
- Tanpa APK, petugas dapat membuka web di Chrome lalu memilih **Tambahkan ke layar utama**.
