# KelasKita — Aplikasi Android Pembelajaran Guru & Siswa (Firebase Auth + Firestore)

Aplikasi pembelajaran Android (`.apk`) **KelasKita** untuk Guru dan Siswa dengan editor materi lengkap bergaya Microsoft Word, pembuat soal berbatas waktu, notifikasi Android per kelas, pelacakan aktivitas siswa real-time, serta penyimpanan data menggunakan **Firebase Authentication + Cloud Firestore**.

## 1. Panduan Menghubungkan Firebase (Auth + Firestore)
1. **Aktifkan Sign-in Method di Firebase Authentication:**
   - Buka Firebase Console → **Authentication** → tab **Sign-in method**.
   - Klik **Email/Password** → aktifkan toggle **Enable** → **Save**.
   *(Guru tetap login pakai NISP & Siswa pakai NISN tanpa OTP — sistem otomatis memetakan ke email internal `@kelaskita.app` di belakang layar.)*
2. **Pasang Aturan Keamanan Firestore:**
   - Buka **Firestore Database** → tab **Rules**.
   - Salin seluruh isi file `firestore.rules` ke editor Rules → klik **Publish**.
3. **Ambil `firebaseConfig` Web App:**
   - Klik ikon gerigi ⚙️ **Project settings** → bagian **Your apps** → klik ikon **`</>` (Web)** jika belum ada → beri nama `KelasKita` → salin objek `firebaseConfig`.
4. **Tempel `firebaseConfig` ke Aplikasi (pilih salah satu cara):**
   - **Cara A (Permanen untuk APK):** Tempel ke file `app/src/main/assets/www/js/firebase-config.js` pada objek `window.KELASKITA_FIREBASE_DEFAULT_CONFIG`.
   - **Cara B (Langsung dari dalam Aplikasi/Emulator):** Masuk **Panel Developer** (7x ketuk logo 🎓 di halaman login atau `Ctrl+Shift+D`) → tab **Firestore** → tempel `firebaseConfig` → klik **Simpan & Hubungkan Cloud**.

## 2. Mencoba Langsung di Emulator APK
1. Klik 2x file **`BUKA_EMULATOR.bat`** (atau buka `emulator.html`).
2. Gunakan **Mode Dual HP** untuk mencoba interaksi real-time Guru ↔ Siswa, tombol **`+8 Jam`** untuk simulasi keterlambatan & nilai buruk (`0`), dan **Mode Single HP** untuk mencoba Daftar & Login Guru/Siswa/Developer.

## 3. Build File `KelasKita.apk` Otomatis via GitHub Actions
1. Setelah `firebase-config.js` terisi, upload seluruh isi folder `kelaskita-apk` ke repository GitHub baru.
2. Pastikan `.github/workflows/build-apk.yml` ikut ter-upload.
3. Buka tab **Actions** di GitHub → tunggu ~1–2 menit sampai centang hijau.
4. Buka menu **Releases** → download **`KelasKita.apk`** dan install di HP Android Anda!
