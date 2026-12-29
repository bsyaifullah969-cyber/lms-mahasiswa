-- Migration v15: Tambahkan kolom rubrik penilaian pada assessment penugasan (100% non-destructive)
ALTER TABLE public.assessments
  ADD COLUMN IF NOT EXISTS grading_rubric text;
