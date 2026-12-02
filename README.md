# LMS Mahasiswa (Next.js + Supabase + Vercel)

Aplikasi **Learning Management System (LMS)** berbasis web untuk **Super Admin**, **Dosen**, dan **Mahasiswa**.

## Fitur Utama

### 1. Super Admin
- Mengakses seluruh fitur sistem & matakuliah
- **Kelola Matakuliah** (`/admin/courses`): input matakuliah dan menetapkan dosen pengampu
- **Kelola Pengguna** (`/admin/users`): membuat akun **Dosen**, **Mahasiswa**, dan **Super Admin**

### 2. Dosen
- **Import Data Mahasiswa via Excel**: download template `.xlsx` (kolom `Nama` & `NIM`), upload Excel untuk membuat akun mahasiswa otomatis dan mendaftarkannya ke matakuliah
- **Input Materi**: unggah file (PDF/PPTX/DOCX), tautan eksternal, dan catatan materi
- **Input Asesmen Materi**: buat **Kuis/Soal** maupun **Penugasan Upload File** lengkap dengan tenggat waktu (*due date*)
- **Input Soal Pilihan Ganda & Essay**: soal Pilihan Ganda dinilai secara **otomatis** saat mahasiswa submit
- **Testing Soal (Mode Mahasiswa)**: simulasi pengerjaan soal sebagai mahasiswa tanpa mencemari nilai mahasiswa asli
- **Histori Pengerjaan & Deteksi Pindah Halaman**: melihat skor PG otomatis, mengoreksi Essay, serta memantau log aktivitas apabila mahasiswa berpindah tab / meninggalkan halaman soal

### 3. Mahasiswa
- Mengakses **Materi** sesuai matakuliah yang diikuti
- Mengerjakan **Soal (PG & Essay)** sebelum *due date* berakhir
- **Upload Penugasan** yang diberikan dosen serta melihat nilai & feedback

---

## Langkah Setup & Deployment

### 1. Setup Supabase
1. Buka https://supabase.com dan buat proyek baru.
2. Buka menu **SQL Editor → New Query**, salin seluruh isi file `supabase/schema.sql`, lalu klik **Run**.
3. Buat akun **Super Admin pertama**:
   - Buka **Authentication → Users → Add User → Create new user** (isi email & password, centang *Auto Confirm User*).
   - Jalankan query berikut di **SQL Editor** untuk menjadikannya `super_admin`:
     ```sql
     UPDATE public.profiles
     SET role = 'super_admin', full_name = 'Super Admin'
     WHERE email = 'email-admin-anda@kampus.ac.id';
     ```
4. Ambil API keys di **Project Settings → API**:
   - `Project URL` → `NEXT_PUBLIC_SUPABASE_URL`
   - `anon public` key → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `service_role` key → `SUPABASE_SERVICE_ROLE_KEY`

### 2. Jalankan Lokal (Opsional)
1. Salin `.env.example` menjadi `.env.local` dan isi ketiga key Supabase di atas.
2. Jalankan:
   ```bash
   npm install
   npm run dev
   ```
3. Buka `http://localhost:3000`.

### 3. Upload ke GitHub
1. Buat repository baru di https://github.com (misal `lms-mahasiswa`).
2. Di folder `lms-mahasiswa`, jalankan:
   ```bash
   git init
   git add .
   git commit -m "Initial commit: LMS Mahasiswa"
   git branch -M main
   git remote add origin https://github.com/<username>/lms-mahasiswa.git
   git push -u origin main
   ```

### 4. Deploy ke Vercel
1. Buka https://vercel.com dan login dengan akun GitHub Anda.
2. Klik **Add New → Project**, lalu pilih repository `lms-mahasiswa`.
3. Pada bagian **Environment Variables**, tambahkan:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
4. Klik **Deploy**. Setelah selesai, LMS Anda langsung online!
