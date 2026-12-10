-- Migration v10: Tambahkan pengaturan waktu pengerjaan per soal (dalam detik)
ALTER TABLE public.questions
  ADD COLUMN IF NOT EXISTS time_limit_seconds integer;
