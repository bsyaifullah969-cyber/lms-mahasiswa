-- ============================================================
-- MIGRATION V7:
-- 1. Kolom angkatan pada profiles (otomatis dari 2 digit pertama NIM)
-- 2. Tabel app_settings untuk Tahun Ajaran Aktif (Ganjil/Genap + Tahun)
-- 3. Opsi shuffle_questions (acak soal) & require_camera (wajib kamera) pada assessments
-- 4. Tipe asesmen baru 'diagram_lab' (Praktikum Diagram Draw.io)
-- 5. Tipe soal baru 'cisco_sim' & 'diagram_sim' agar simulasi bisa masuk ke Quiz
-- ============================================================

-- 1. Angkatan Mahasiswa pada profiles
ALTER TABLE public.profiles
ADD COLUMN IF NOT EXISTS angkatan TEXT;

-- Auto-isi angkatan untuk data mahasiswa yang sudah memiliki NIM (2 digit depan NIM -> 20XX)
UPDATE public.profiles
SET angkatan = '20' || substring(regexp_replace(nim, '[^0-9]', '', 'g') from 1 for 2)
WHERE role = 'mahasiswa'
  AND nim IS NOT NULL
  AND length(regexp_replace(nim, '[^0-9]', '', 'g')) >= 2
  AND (angkatan IS NULL OR angkatan = '');

-- 2. Tabel Pengaturan Tahun Ajaran Aktif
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

-- 3. Opsi soal acak & wajib kamera pada assessments
ALTER TABLE public.assessments
ADD COLUMN IF NOT EXISTS shuffle_questions BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN IF NOT EXISTS require_camera BOOLEAN NOT NULL DEFAULT true;

-- 4. Perluas CHECK constraint assessments.type untuk mendukung 'diagram_lab'
DO $$
DECLARE
  con_name TEXT;
BEGIN
  SELECT tc.constraint_name INTO con_name
  FROM information_schema.table_constraints tc
  JOIN information_schema.check_constraints cc ON tc.constraint_name = cc.constraint_name
  WHERE tc.table_schema = 'public'
    AND tc.table_name = 'assessments'
    AND tc.constraint_type = 'CHECK'
    AND cc.check_clause LIKE '%network_lab%'
  LIMIT 1;

  IF con_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.assessments DROP CONSTRAINT %I', con_name);
  END IF;
END $$;

ALTER TABLE public.assessments
ADD CONSTRAINT assessments_type_check
CHECK (type IN ('quiz', 'assignment', 'network_lab', 'diagram_lab'));

-- 5. Perluas CHECK constraint questions.type untuk mendukung 'cisco_sim' & 'diagram_sim'
DO $$
DECLARE
  con_name TEXT;
BEGIN
  SELECT tc.constraint_name INTO con_name
  FROM information_schema.table_constraints tc
  JOIN information_schema.check_constraints cc ON tc.constraint_name = cc.constraint_name
  WHERE tc.table_schema = 'public'
    AND tc.table_name = 'questions'
    AND tc.constraint_type = 'CHECK'
    AND cc.check_clause LIKE '%multiple_choice%'
  LIMIT 1;

  IF con_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.questions DROP CONSTRAINT %I', con_name);
  END IF;
END $$;

ALTER TABLE public.questions
ADD CONSTRAINT questions_type_check
CHECK (type IN ('multiple_choice', 'essay', 'cisco_sim', 'diagram_sim'));
