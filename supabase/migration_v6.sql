-- ============================================================================
-- MIGRATION V6: Kunci Jawaban Uraian (Reference Answer) Dosen pada Soal Essay
-- Jalankan script ini di Supabase Dashboard -> SQL Editor -> New Query
-- ============================================================================

ALTER TABLE public.questions
  ADD COLUMN IF NOT EXISTS reference_answer TEXT;
