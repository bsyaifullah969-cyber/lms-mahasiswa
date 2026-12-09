-- ============================================================
-- MIGRATION V7 (Enum-safe):
-- 1. Kolom angkatan pada profiles (otomatis dari 2 digit pertama NIM)
-- 2. Tabel app_settings untuk Tahun Ajaran Aktif (Ganjil/Genap + Tahun)
-- 3. Opsi shuffle_questions (acak soal) & require_camera (wajib kamera) pada assessments
-- 4. Nilai enum baru 'diagram_lab' pada assessment_type
-- 5. Nilai enum baru 'cisco_sim' & 'diagram_sim' pada question_type
-- ============================================================

-- Tambah nilai enum untuk tipe asesmen & tipe soal
ALTER TYPE public.assessment_type ADD VALUE IF NOT EXISTS 'diagram_lab';
ALTER TYPE public.question_type ADD VALUE IF NOT EXISTS 'cisco_sim';
ALTER TYPE public.question_type ADD VALUE IF NOT EXISTS 'diagram_sim';

-- Kolom tambahan pada assessments (v5 + v7)
ALTER TABLE public.assessments
  ADD COLUMN IF NOT EXISTS mc_seconds INTEGER DEFAULT 60,
  ADD COLUMN IF NOT EXISTS essay_seconds INTEGER DEFAULT 180,
  ADD COLUMN IF NOT EXISTS shuffle_questions BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS require_camera BOOLEAN NOT NULL DEFAULT true;

-- Kolom tambahan pada questions (v6)
ALTER TABLE public.questions
  ADD COLUMN IF NOT EXISTS reference_answer TEXT;

-- Kolom angkatan pada profiles (otomatis dari 2 digit pertama NIM)
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS angkatan TEXT;

UPDATE public.profiles
SET angkatan = '20' || substring(regexp_replace(nim, '[^0-9]', '', 'g') from 1 for 2)
WHERE role = 'mahasiswa'
  AND nim IS NOT NULL
  AND length(regexp_replace(nim, '[^0-9]', '', 'g')) >= 2
  AND (angkatan IS NULL OR angkatan = '');

-- Tabel Pengaturan Tahun Ajaran Aktif
CREATE TABLE IF NOT EXISTS public.app_settings (
  id TEXT PRIMARY KEY DEFAULT 'active',
  academic_year TEXT NOT NULL DEFAULT '2025/2026',
  semester_type TEXT NOT NULL DEFAULT 'Ganjil' CHECK (semester_type IN ('Ganjil', 'Genap')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL
);

INSERT INTO public.app_settings (id, academic_year, semester_type)
VALUES ('active', '2025/2026', 'Ganjil')
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "app_settings_select_authenticated" ON public.app_settings;
CREATE POLICY "app_settings_select_authenticated"
ON public.app_settings FOR SELECT
TO authenticated
USING (true);

DROP POLICY IF EXISTS "app_settings_write_super_admin" ON public.app_settings;
CREATE POLICY "app_settings_write_super_admin"
ON public.app_settings FOR ALL
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.role = 'super_admin'
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.role = 'super_admin'
  )
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.app_settings TO authenticated, service_role;
