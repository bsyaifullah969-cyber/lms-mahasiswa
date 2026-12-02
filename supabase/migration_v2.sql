-- ============================================================================
-- MIGRATION V2: Prodi, User Active Status, Quiz Extra Attempts, Tab Penalty
-- Jalankan script ini di Supabase Dashboard -> SQL Editor -> New Query
-- ============================================================================

-- 1. Tambah kolom prodi & is_active pada profiles
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS prodi TEXT,
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

-- 2. Set Prodi 'Sistem Informasi' untuk semua mahasiswa yang sudah ada di database
UPDATE public.profiles
SET prodi = 'Sistem Informasi'
WHERE role = 'mahasiswa' AND (prodi IS NULL OR TRIM(prodi) = '');

-- 3. Update trigger handle_new_user agar ikut menyimpan prodi
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, nim, prodi, role, is_active)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1)),
    NULLIF(NEW.raw_user_meta_data->>'nim', ''),
    NULLIF(NEW.raw_user_meta_data->>'prodi', ''),
    COALESCE((NEW.raw_user_meta_data->>'role')::user_role, 'mahasiswa'),
    TRUE
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

-- 4. Tambah max_attempts pada assessments (default 1 kali pengerjaan)
ALTER TABLE public.assessments
  ADD COLUMN IF NOT EXISTS max_attempts INTEGER NOT NULL DEFAULT 1;

-- 5. Tabel tambahan kesempatan pengerjaan Quiz per mahasiswa oleh Dosen
CREATE TABLE IF NOT EXISTS public.quiz_extra_attempts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  assessment_id UUID NOT NULL REFERENCES public.assessments(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  extra_attempts INTEGER NOT NULL DEFAULT 1,
  granted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(assessment_id, student_id)
);

ALTER TABLE public.quiz_extra_attempts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Quiz extra attempts readable by owner, course dosen, or super_admin" ON public.quiz_extra_attempts;
CREATE POLICY "Quiz extra attempts readable by owner, course dosen, or super_admin"
  ON public.quiz_extra_attempts FOR SELECT TO authenticated
  USING (
    student_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.assessments a
      WHERE a.id = assessment_id
        AND (public.is_super_admin() OR public.is_course_dosen(a.course_id))
    )
  );

DROP POLICY IF EXISTS "Super admin and course dosen can manage quiz extra attempts" ON public.quiz_extra_attempts;
CREATE POLICY "Super admin and course dosen can manage quiz extra attempts"
  ON public.quiz_extra_attempts FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.assessments a
      WHERE a.id = assessment_id
        AND (public.is_super_admin() OR public.is_course_dosen(a.course_id))
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.assessments a
      WHERE a.id = assessment_id
        AND (public.is_super_admin() OR public.is_course_dosen(a.course_id))
    )
  );

-- 6. Tambah kolom tracking durasi keluar tab & approval penalti pada quiz_attempts
ALTER TABLE public.quiz_attempts
  ADD COLUMN IF NOT EXISTS total_away_seconds INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS penalty_points NUMERIC(6,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS penalty_approved BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS penalty_approved_at TIMESTAMPTZ;

-- 7. Pastikan GRANT untuk tabel baru
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated, service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;
GRANT ALL ON ALL ROUTINES IN SCHEMA public TO authenticated, service_role;
