-- ============================================================================
-- MIGRATION V4: Modul Simulasi Jaringan (Packet Tracer Web) & Praktikum Jaringan
-- Jalankan script ini di Supabase Dashboard -> SQL Editor -> New Query
-- ============================================================================

-- 1. Tambah flag enable_network_sim pada courses (hanya aktif di matkul Jaringan / diatur Super Admin)
ALTER TABLE public.courses
  ADD COLUMN IF NOT EXISTS enable_network_sim BOOLEAN NOT NULL DEFAULT FALSE;

-- Aktifkan otomatis untuk matakuliah yang namanya mengandung "Jaringan"
UPDATE public.courses
SET enable_network_sim = TRUE
WHERE name ILIKE '%jaringan%';

-- 2. Tambah tipe asesmen 'network_lab' pada enum assessment_type
DO $$ BEGIN
  ALTER TYPE assessment_type ADD VALUE IF NOT EXISTS 'network_lab';
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- 3. Tambah kolom instruksi soal & template topologi awal pada assessments
ALTER TABLE public.assessments
  ADD COLUMN IF NOT EXISTS lab_instructions TEXT,
  ADD COLUMN IF NOT EXISTS initial_topology JSONB;

-- 4. Tabel pengumpulan Praktikum Simulasi Jaringan mahasiswa
CREATE TABLE IF NOT EXISTS public.network_lab_submissions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  assessment_id UUID NOT NULL REFERENCES public.assessments(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  topology JSONB NOT NULL DEFAULT '{"nodes":[],"links":[]}'::jsonb,
  ping_logs JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted')),
  tab_switch_count INTEGER NOT NULL DEFAULT 0,
  total_away_seconds INTEGER NOT NULL DEFAULT 0,
  activity_logs JSONB NOT NULL DEFAULT '[]'::jsonb,
  grade NUMERIC(6,2),
  feedback TEXT,
  last_saved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  submitted_at TIMESTAMPTZ,
  UNIQUE(assessment_id, student_id)
);

ALTER TABLE public.network_lab_submissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Network lab readable by owner, course dosen, or super_admin" ON public.network_lab_submissions;
CREATE POLICY "Network lab readable by owner, course dosen, or super_admin"
  ON public.network_lab_submissions FOR SELECT TO authenticated
  USING (
    student_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.assessments a
      WHERE a.id = assessment_id
        AND (public.is_super_admin() OR public.is_course_dosen(a.course_id))
    )
  );

DROP POLICY IF EXISTS "Students can insert own network lab submissions" ON public.network_lab_submissions;
CREATE POLICY "Students can insert own network lab submissions"
  ON public.network_lab_submissions FOR INSERT TO authenticated
  WITH CHECK (student_id = auth.uid());

DROP POLICY IF EXISTS "Owner, course dosen, and super_admin can update network lab submissions" ON public.network_lab_submissions;
CREATE POLICY "Owner, course dosen, and super_admin can update network lab submissions"
  ON public.network_lab_submissions FOR UPDATE TO authenticated
  USING (
    student_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.assessments a
      WHERE a.id = assessment_id
        AND (public.is_super_admin() OR public.is_course_dosen(a.course_id))
    )
  );

DROP POLICY IF EXISTS "Course dosen and super_admin can delete network lab submissions" ON public.network_lab_submissions;
CREATE POLICY "Course dosen and super_admin can delete network lab submissions"
  ON public.network_lab_submissions FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.assessments a
      WHERE a.id = assessment_id
        AND (public.is_super_admin() OR public.is_course_dosen(a.course_id))
    )
  );

-- 5. GRANT untuk tabel baru
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated, service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;
GRANT ALL ON ALL ROUTINES IN SCHEMA public TO authenticated, service_role;
