# SUSTER: Survei Sistematis Terintegrasi

Satu Platform, Berbagai Kegiatan Survei.

SUSTER mengelola banyak kegiatan survei lapangan sekaligus. Tiap kegiatan punya spreadsheet, kategori foto, tag, dan folder Google Drive sendiri. Petugas memotret dengan HP, SUSTER menambahkan lokasi dan tag, menyimpan foto original dan geotagged ke Drive, lalu mencatatnya di spreadsheet.

| Folder | Isi |
|---|---|
| `backend/` | API Google Apps Script |
| `web/` | Aplikasi web dan PWA, diterbitkan ke GitHub Pages |
| `android/` | Aplikasi Android |
| `test/` | Tes otomatis dan server simulasi |
| `docs/` | Dokumentasi |

```
npm test        # tes backend
npm run dev     # aplikasi lokal dengan Google tiruan di http://localhost:4173
```

Tidak ada dependensi npm yang perlu dipasang. Butuh Node.js 22 atau lebih baru.

Mulai dari [DEPLOYMENT](docs/DEPLOYMENT.md), lalu [ADMIN_GUIDE](docs/ADMIN_GUIDE.md) dan [USER_GUIDE](docs/USER_GUIDE.md).
