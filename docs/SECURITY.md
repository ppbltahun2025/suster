# Keamanan

## Perlindungan yang berlaku

- Token login Google diperiksa di backend: penerbit, client ID, email terverifikasi, dan masa berlaku.
- Token sesi berlaku 7 hari dan hanya disimpan sebagai hash. Menonaktifkan pengguna langsung memutus aksesnya.
- Tiap aksi memeriksa peran dan keanggotaan kegiatan. Kegiatan milik orang lain dijawab sebagai tidak ditemukan.
- Admin Survei hanya bisa menghubungkan spreadsheet dan folder yang boleh ia edit sendiri, walaupun akun SUSTER punya akses lebih luas. Super Admin dikecualikan.
- Pada mode Drive petugas, backend memastikan file benar-benar milik petugas yang login.
- File diperiksa dari isinya, hanya JPEG, PNG, dan WebP, maksimal 15 MB.
- Teks yang diawali `=`, `+`, `-`, atau `@` ditulis sebagai teks, bukan formula.
- 240 permintaan per menit per sesi.
- SUSTER tidak menyimpan refresh token, client secret, atau password.

## Hal yang perlu Anda ketahui

- Alamat backend dapat dipanggil siapa saja di internet karena GitHub Pages tidak bisa mengirim cookie Google. Semua data tetap membutuhkan token sesi.
- Row Level Security adalah fitur PostgreSQL dan tidak ada di sini. Penggantinya, `SUSTER_DB` hanya dibuka oleh akun SUSTER dan semua akses lewat pemeriksaan di backend.
- Siapa pun yang bisa masuk ke akun SUSTER dapat membuka semua data. Aktifkan verifikasi dua langkah di akun itu.
- Foto draf di HP tidak dienkripsi. Gunakan kunci layar.
- Lokasi GPS berasal dari HP. Aplikasi lokasi palsu tidak dapat dideteksi dari browser.
- Larangan memilih dari galeri diterapkan di aplikasi. Pengguna yang memodifikasi aplikasi masih bisa mengakalinya.
