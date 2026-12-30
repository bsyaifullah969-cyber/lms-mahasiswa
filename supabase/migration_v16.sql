-- Migration v16: Tambahkan pengaturan maksimal ukuran file (MB) pada assessment penugasan (100% non-destructive)
ALTER TABLE public.assessments
  ADD COLUMN IF NOT EXISTS max_file_size_mb numeric(5,2) NOT NULL DEFAULT 4;
