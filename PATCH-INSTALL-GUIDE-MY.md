# MUTHAQUS GLOBAL ENTERPRISE — Panduan Patch Selaras & Security

Pakej ini mengandungi **fail yang ditambah atau diubah sahaja**. Ia bukan full website ZIP.

## Cara pasang

1. Buat backup/branch baru untuk repository `kimmyrei/vansytem-` terlebih dahulu.
2. Extract ZIP ini ke folder utama repository (folder yang mengandungi `app.js`, `index.html`, `vercel.json` dan `api/`).
3. Benarkan fail baharu ditambah dan fail dengan nama sama diganti. Pastikan struktur folder dikekalkan:
   - fail di root kekal di root;
   - pasangan fail di `public/` kekal di `public/`;
   - fail API digabungkan ke folder `api/`.
4. Jangan pindahkan fail root ke `public/` atau sebaliknya. Kedua-dua salinan static yang berkaitan telah disamakan dalam patch ini.
5. Commit dan push ke GitHub. Semak deployment Vercel selepas build selesai.

## Tetapan Vercel

- Kekalkan `MONGODB_URI` sedia ada; jangan kongsi nilainya.
- Jika koleksi MongoDB `admins` **sudah mempunyai akaun Admin**, tiada bootstrap variable diperlukan.
- Jika koleksi `admins` kosong, tambah Environment Variables berikut di Vercel sebelum deploy:
  - `ADMIN_BOOTSTRAP_USERNAME`
  - `ADMIN_BOOTSTRAP_PASSWORD` — sekurang-kurangnya 12 aksara dan maksimum 72 bait UTF-8.
- Kod ini tidak lagi mencipta akaun lalai `admin / admin123`. Jika akaun lama dengan kata laluan lemah itu masih wujud dalam MongoDB, log masuk dan tukar kata laluannya dengan segera melalui Admin Settings.
- Selepas deploy, log masuk semula. Sistem baru menggunakan sesi server melalui cookie `HttpOnly`; rekod localStorage lama tidak memadai untuk mengakses API.

## Driver

1. Log masuk sebagai Admin.
2. Buka **People & Transport → Driver Management**.
3. Cipta akaun pemandu dan tetapkan kata laluan sementara (minimum 12 aksara).
4. Pemandu buka `driver-login.html` dan log masuk.
5. Pemandu diwajibkan menukar kata laluan sementara pada log masuk pertama.
6. Admin boleh menetapkan pelajar, meminta kemas kini, dan menyahaktifkan akaun. Penyahaktifan memadamkan sesi aktif pemandu.

Driver API menggunakan endpoint Vercel `/api/driver?action=...` dan MongoDB native driver projek ini. Fail Express/Mongoose add-on terdahulu seperti `routes/driver.routes.js`, `Driver.js` atau `DriverDailyReport.js` **bukan** sebahagian daripada integrasi ini.

## Pembaikan keselamatan yang dibuat

- Private Admin, Parent dan Driver API memerlukan sesi server serta role yang sepadan.
- Sesi menggunakan token rawak; hanya hash token disimpan dalam MongoDB. Cookie ialah `HttpOnly`, `SameSite=Lax`, dan `Secure` di production.
- Permintaan mutasi menyemak origin yang sama.
- Login mempunyai lockout akaun selepas lima cubaan gagal selama 15 minit.
- Kata laluan baharu menggunakan bcrypt dan minimum 12 aksara; had 72 bait UTF-8 dikekalkan untuk keserasian bcrypt.
- API backup tidak mengeksport password hash atau token reset, dan tidak memulihkan kelayakan Admin.
- Akaun Parent yang dinyahaktifkan/dipadam kehilangan sesi aktif.
- Input resit mengesahkan jenis, saiz sebenar dan tandatangan fail JPG/PNG/WebP/PDF.
- Data dinamik tertentu di-escape sebelum dimasukkan ke HTML.
- Header keselamatan HTTP ditambah melalui `vercel.json`.
- Sidebar desktop dan navigasi mudah alih diseragamkan untuk semua halaman Admin dan Parent; pasangan root/`public` disamakan.

## Had dan perkara yang masih perlu diuji

- Tiada sistem boleh dijamin bebas daripada semua kelemahan. Patch ini **belum menjalani penetration test** dan belum diuji pada deployment Vercel/MongoDB sebenar.
- Login mempunyai lockout berdasarkan akaun; IP-based rate limiting/CAPTCHA belum ditambah.
- Reset kata laluan Parent secara kendiri dinyahaktifkan sementara sehingga pengesahan e-mel/OTP disediakan. Ini mengelakkan reset hanya berdasarkan e-mel dan nombor telefon.
- Dokumen pemandu sekarang menerima pautan HTTPS sahaja. Private file storage/upload untuk MyKad, lesen dan dokumen kenderaan belum dikonfigurasikan. Jangan gunakan pautan awam untuk dokumen sensitif.
- Halaman HTML statik masih boleh dimuat turun oleh pelawat; data sulit dan tindakan sebenar dilindungi pada API server, bukan dengan menyembunyikan fail HTML.
- Selepas deploy, uji dalam persekitaran sebenar: Admin login, Parent login, pendaftaran anak, pembayaran/resit, kelulusan Admin, Driver login/tukar kata laluan, assignment pelajar, update reminder, dan logout.
- Jika PWA masih memaparkan fail lama, buat hard refresh atau clear site data/cache supaya service worker versi baharu diambil.

## Senarai kandungan

ZIP ini mengekalkan path asal. Ia mengandungi hanya fail yang berubah/ditambah di root, `public/` dan `api/`, bersama panduan ini.
