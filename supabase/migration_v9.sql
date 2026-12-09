-- ============================================================
-- MIGRATION V9:
-- Data training multi-sudut (Depan, Kiri, Kanan + Foto Upload)
-- yang disimpan di backend untuk verifikasi wajah saat ujian.
-- ============================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS face_training_samples JSONB;
