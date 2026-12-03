-- ============================================================================
-- MIGRATION V5: Waktu per Soal Pilihan Ganda & Essay pada Quiz
-- Jalankan script ini di Supabase Dashboard -> SQL Editor -> New Query
-- ============================================================================

ALTER TABLE public.assessments
  ADD COLUMN IF NOT EXISTS mc_seconds INTEGER DEFAULT 60,
  ADD COLUMN IF NOT EXISTS essay_seconds INTEGER DEFAULT 180;
