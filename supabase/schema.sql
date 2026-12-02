-- ============================================================================
-- LMS MAHASISWA - SUPABASE DATABASE SCHEMA & RLS POLICIES
-- Jalankan seluruh script ini di Supabase Dashboard -> SQL Editor -> New Query
-- ============================================================================

-- 1. EXTENSIONS
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 2. CUSTOM TYPES
DO $$ BEGIN
  CREATE TYPE user_role AS ENUM ('super_admin', 'dosen', 'mahasiswa');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE assessment_type AS ENUM ('quiz', 'assignment');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE question_type AS ENUM ('multiple_choice', 'essay');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- 3. TABLES

-- 3.1 Profiles (terhubung dengan auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  nim TEXT UNIQUE,
  role user_role NOT NULL DEFAULT 'mahasiswa',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3.2 Courses (Matakuliah)
CREATE TABLE IF NOT EXISTS public.courses (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  semester TEXT DEFAULT 'Ganjil 2026/2027',
  dosen_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3.3 Enrollments (Mahasiswa terdaftar di Matakuliah)
CREATE TABLE IF NOT EXISTS public.enrollments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  course_id UUID NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  enrolled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(course_id, student_id)
);

-- 3.4 Materials (Materi Perkuliahan)
CREATE TABLE IF NOT EXISTS public.materials (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  course_id UUID NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  content TEXT,
  file_url TEXT,
  file_name TEXT,
  external_url TEXT,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3.5 Assessments (Asesmen: Kuis/Soal atau Penugasan Upload)
CREATE TABLE IF NOT EXISTS public.assessments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  course_id UUID NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  type assessment_type NOT NULL DEFAULT 'quiz',
  due_date TIMESTAMPTZ NOT NULL,
  duration_minutes INTEGER DEFAULT 60,
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3.6 Questions (Soal Pilihan Ganda & Essay)
CREATE TABLE IF NOT EXISTS public.questions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  assessment_id UUID NOT NULL REFERENCES public.assessments(id) ON DELETE CASCADE,
  type question_type NOT NULL DEFAULT 'multiple_choice',
  question_text TEXT NOT NULL,
  -- options format: [{"key": "A", "text": "Pilihan A"}, {"key": "B", "text": "Pilihan B"}, ...]
  options JSONB DEFAULT '[]'::jsonb,
  correct_option TEXT, -- e.g. 'A', 'B', 'C', 'D' (khusus multiple_choice)
  points INTEGER NOT NULL DEFAULT 10,
  order_index INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3.7 Quiz Attempts (Histori Pengerjaan Soal + Log Deteksi Pindah Halaman)
CREATE TABLE IF NOT EXISTS public.quiz_attempts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  assessment_id UUID NOT NULL REFERENCES public.assessments(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  submitted_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'submitted')),
  auto_score NUMERIC(6,2) NOT NULL DEFAULT 0,
  manual_score NUMERIC(6,2) NOT NULL DEFAULT 0,
  total_score NUMERIC(6,2) NOT NULL DEFAULT 0,
  max_score NUMERIC(6,2) NOT NULL DEFAULT 0,
  tab_switch_count INTEGER NOT NULL DEFAULT 0,
  -- activity_logs format: [{"event": "tab_hidden"|"window_blur"|"tab_returned", "timestamp": "...", "away_seconds": 5}]
  activity_logs JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_test_attempt BOOLEAN NOT NULL DEFAULT FALSE
);

-- 3.8 Quiz Answers (Detail Jawaban Mahasiswa per Soal)
CREATE TABLE IF NOT EXISTS public.quiz_answers (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  attempt_id UUID NOT NULL REFERENCES public.quiz_attempts(id) ON DELETE CASCADE,
  question_id UUID NOT NULL REFERENCES public.questions(id) ON DELETE CASCADE,
  selected_option TEXT,
  essay_answer TEXT,
  is_correct BOOLEAN,
  points_awarded NUMERIC(6,2) NOT NULL DEFAULT 0,
  UNIQUE(attempt_id, question_id)
);

-- 3.9 Assignment Submissions (Upload Penugasan Mahasiswa)
CREATE TABLE IF NOT EXISTS public.assignment_submissions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  assessment_id UUID NOT NULL REFERENCES public.assessments(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  file_url TEXT NOT NULL,
  file_name TEXT NOT NULL,
  notes TEXT,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  grade NUMERIC(6,2),
  feedback TEXT,
  UNIQUE(assessment_id, student_id)
);

-- 4. HELPER FUNCTIONS FOR RLS
CREATE OR REPLACE FUNCTION public.get_my_role()
RETURNS user_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'super_admin'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_course_dosen(p_course_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.courses WHERE id = p_course_id AND dosen_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.is_enrolled(p_course_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.enrollments WHERE course_id = p_course_id AND student_id = auth.uid()
  );
$$;

-- 5. TRIGGER OTOMATIS MEMBUAT PROFILE SAAT USER SIGNUP
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, nim, role)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1)),
    NULLIF(NEW.raw_user_meta_data->>'nim', ''),
    COALESCE((NEW.raw_user_meta_data->>'role')::user_role, 'mahasiswa')
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 6. GRANTS & ENABLE ROW LEVEL SECURITY (RLS)
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated, service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;
GRANT ALL ON ALL ROUTINES IN SCHEMA public TO authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO authenticated, service_role;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.materials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assessments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quiz_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quiz_answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assignment_submissions ENABLE ROW LEVEL SECURITY;

-- 7. RLS POLICIES

-- 7.1 Profiles
CREATE POLICY "Profiles readable by authenticated users"
  ON public.profiles FOR SELECT TO authenticated
  USING (true);

CREATE POLICY "Super admin can manage all profiles"
  ON public.profiles FOR ALL TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

CREATE POLICY "Users can update own profile name"
  ON public.profiles FOR UPDATE TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- 7.2 Courses
CREATE POLICY "Courses readable by super_admin, assigned dosen, or enrolled students"
  ON public.courses FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR dosen_id = auth.uid()
    OR public.is_enrolled(id)
  );

CREATE POLICY "Super admin can manage courses"
  ON public.courses FOR ALL TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- 7.3 Enrollments
CREATE POLICY "Enrollments readable by super_admin, course dosen, or self"
  ON public.enrollments FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR public.is_course_dosen(course_id)
    OR student_id = auth.uid()
  );

CREATE POLICY "Super admin and course dosen can manage enrollments"
  ON public.enrollments FOR ALL TO authenticated
  USING (public.is_super_admin() OR public.is_course_dosen(course_id))
  WITH CHECK (public.is_super_admin() OR public.is_course_dosen(course_id));

-- 7.4 Materials
CREATE POLICY "Materials readable by super_admin, course dosen, or enrolled students"
  ON public.materials FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR public.is_course_dosen(course_id)
    OR public.is_enrolled(course_id)
  );

CREATE POLICY "Super admin and course dosen can manage materials"
  ON public.materials FOR ALL TO authenticated
  USING (public.is_super_admin() OR public.is_course_dosen(course_id))
  WITH CHECK (public.is_super_admin() OR public.is_course_dosen(course_id));

-- 7.5 Assessments
CREATE POLICY "Assessments readable by super_admin, course dosen, or enrolled students"
  ON public.assessments FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR public.is_course_dosen(course_id)
    OR (public.is_enrolled(course_id) AND is_published = true)
  );

CREATE POLICY "Super admin and course dosen can manage assessments"
  ON public.assessments FOR ALL TO authenticated
  USING (public.is_super_admin() OR public.is_course_dosen(course_id))
  WITH CHECK (public.is_super_admin() OR public.is_course_dosen(course_id));

-- 7.6 Questions
CREATE POLICY "Questions readable by super_admin, course dosen, or enrolled students"
  ON public.questions FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.assessments a
      WHERE a.id = assessment_id
        AND (
          public.is_super_admin()
          OR public.is_course_dosen(a.course_id)
          OR (public.is_enrolled(a.course_id) AND a.is_published = true)
        )
    )
  );

CREATE POLICY "Super admin and course dosen can manage questions"
  ON public.questions FOR ALL TO authenticated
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

-- 7.7 Quiz Attempts
CREATE POLICY "Quiz attempts readable by owner, course dosen, or super_admin"
  ON public.quiz_attempts FOR SELECT TO authenticated
  USING (
    student_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.assessments a
      WHERE a.id = assessment_id
        AND (public.is_super_admin() OR public.is_course_dosen(a.course_id))
    )
  );

CREATE POLICY "Users can create own quiz attempts"
  ON public.quiz_attempts FOR INSERT TO authenticated
  WITH CHECK (student_id = auth.uid());

CREATE POLICY "Owner, course dosen, and super_admin can update quiz attempts"
  ON public.quiz_attempts FOR UPDATE TO authenticated
  USING (
    student_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.assessments a
      WHERE a.id = assessment_id
        AND (public.is_super_admin() OR public.is_course_dosen(a.course_id))
    )
  );

CREATE POLICY "Super admin and course dosen can delete quiz attempts"
  ON public.quiz_attempts FOR DELETE TO authenticated
  USING (
    student_id = auth.uid() AND is_test_attempt = true
    OR EXISTS (
      SELECT 1 FROM public.assessments a
      WHERE a.id = assessment_id
        AND (public.is_super_admin() OR public.is_course_dosen(a.course_id))
    )
  );

-- 7.8 Quiz Answers
CREATE POLICY "Quiz answers readable by attempt owner, course dosen, or super_admin"
  ON public.quiz_answers FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.quiz_attempts qa
      JOIN public.assessments a ON a.id = qa.assessment_id
      WHERE qa.id = attempt_id
        AND (
          qa.student_id = auth.uid()
          OR public.is_super_admin()
          OR public.is_course_dosen(a.course_id)
        )
    )
  );

CREATE POLICY "Attempt owner can insert or update quiz answers"
  ON public.quiz_answers FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.quiz_attempts qa
      JOIN public.assessments a ON a.id = qa.assessment_id
      WHERE qa.id = attempt_id
        AND (
          qa.student_id = auth.uid()
          OR public.is_super_admin()
          OR public.is_course_dosen(a.course_id)
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.quiz_attempts qa
      JOIN public.assessments a ON a.id = qa.assessment_id
      WHERE qa.id = attempt_id
        AND (
          qa.student_id = auth.uid()
          OR public.is_super_admin()
          OR public.is_course_dosen(a.course_id)
        )
    )
  );

-- 7.9 Assignment Submissions
CREATE POLICY "Submissions readable by owner, course dosen, or super_admin"
  ON public.assignment_submissions FOR SELECT TO authenticated
  USING (
    student_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.assessments a
      WHERE a.id = assessment_id
        AND (public.is_super_admin() OR public.is_course_dosen(a.course_id))
    )
  );

CREATE POLICY "Students can insert and update own submissions"
  ON public.assignment_submissions FOR INSERT TO authenticated
  WITH CHECK (student_id = auth.uid());

CREATE POLICY "Students and course dosen can update submissions"
  ON public.assignment_submissions FOR UPDATE TO authenticated
  USING (
    student_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.assessments a
      WHERE a.id = assessment_id
        AND (public.is_super_admin() OR public.is_course_dosen(a.course_id))
    )
  );

-- 8. STORAGE BUCKETS & POLICIES
INSERT INTO storage.buckets (id, name, public)
VALUES ('materials', 'materials', true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO storage.buckets (id, name, public)
VALUES ('submissions', 'submissions', true)
ON CONFLICT (id) DO NOTHING;

-- Storage Policies: Materials
CREATE POLICY "Authenticated users can read materials files"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'materials');

CREATE POLICY "Dosen and super_admin can upload materials files"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'materials'
    AND public.get_my_role() IN ('super_admin', 'dosen')
  );

CREATE POLICY "Dosen and super_admin can delete materials files"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'materials'
    AND public.get_my_role() IN ('super_admin', 'dosen')
  );

-- Storage Policies: Submissions
CREATE POLICY "Authenticated users can read submission files"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'submissions');

CREATE POLICY "Authenticated users can upload submission files"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'submissions');

CREATE POLICY "Users can update own submission files"
  ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'submissions');
