-- Migration v11:
-- 1. Mode pengumpulan assessment (individual / group) & referensi laporan proyek untuk koreksi essay AI Gemini
-- 2. Tabel kelompok (assessment_groups & assessment_group_members)
-- 3. Kolom Google Drive & teks ekstrak laporan pada assignment_submissions
-- 4. Kolom feedback AI Gemini pada quiz_answers

ALTER TABLE public.assessments
  ADD COLUMN IF NOT EXISTS submission_mode text NOT NULL DEFAULT 'individual';

ALTER TABLE public.assessments
  ADD COLUMN IF NOT EXISTS reference_assessment_id uuid REFERENCES public.assessments(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.assessment_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assessment_id uuid NOT NULL REFERENCES public.assessments(id) ON DELETE CASCADE,
  name text NOT NULL,
  leader_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.assessment_group_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES public.assessment_groups(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  joined_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(group_id, student_id)
);

ALTER TABLE public.assignment_submissions
  ADD COLUMN IF NOT EXISTS group_id uuid REFERENCES public.assessment_groups(id) ON DELETE SET NULL;

ALTER TABLE public.assignment_submissions
  ADD COLUMN IF NOT EXISTS drive_file_id text;

ALTER TABLE public.assignment_submissions
  ADD COLUMN IF NOT EXISTS extracted_text text;

ALTER TABLE public.quiz_answers
  ADD COLUMN IF NOT EXISTS ai_feedback text;

ALTER TABLE public.assessment_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assessment_group_members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "assessment_groups_select_auth" ON public.assessment_groups;
CREATE POLICY "assessment_groups_select_auth" ON public.assessment_groups
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "assessment_groups_manage_dosen" ON public.assessment_groups;
CREATE POLICY "assessment_groups_manage_dosen" ON public.assessment_groups
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role IN ('super_admin', 'dosen')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role IN ('super_admin', 'dosen')
    )
  );

DROP POLICY IF EXISTS "assessment_group_members_select_auth" ON public.assessment_group_members;
CREATE POLICY "assessment_group_members_select_auth" ON public.assessment_group_members
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "assessment_group_members_manage_leader_or_dosen" ON public.assessment_group_members;
CREATE POLICY "assessment_group_members_manage_leader_or_dosen" ON public.assessment_group_members
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role IN ('super_admin', 'dosen')
    )
    OR EXISTS (
      SELECT 1 FROM public.assessment_groups g
      WHERE g.id = group_id AND g.leader_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role IN ('super_admin', 'dosen')
    )
    OR EXISTS (
      SELECT 1 FROM public.assessment_groups g
      WHERE g.id = group_id AND g.leader_id = auth.uid()
    )
  );
