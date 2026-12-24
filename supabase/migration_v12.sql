-- Migration v12: Toggle aktif/nonaktif pengecekan Remote/CDP & verifikasi geser manusia per assessment
ALTER TABLE public.assessments
  ADD COLUMN IF NOT EXISTS require_remote_check boolean NOT NULL DEFAULT true;
