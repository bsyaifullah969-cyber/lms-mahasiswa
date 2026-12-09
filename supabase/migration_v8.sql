-- ============================================================
-- MIGRATION V8:
-- Kolom foto wajah referensi & data training (embedding 3D) mahasiswa
-- untuk verifikasi identitas wajah saat ujian berlangsung.
-- ============================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS face_photo_url TEXT,
  ADD COLUMN IF NOT EXISTS face_embedding JSONB;
