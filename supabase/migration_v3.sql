-- ============================================================================
-- MIGRATION V3: Kelas Mahasiswa & Matkul, Kode Matkul + Kelas Unik,
--               Multi-Dosen per Matakuliah (Team Teaching)
-- Jalankan script ini di Supabase Dashboard -> SQL Editor -> New Query
-- ============================================================================

-- 1. Tambah kolom kelas pada profiles
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS kelas TEXT;

-- 2. Set 'Kelas A' untuk semua mahasiswa yang sudah ada di database
UPDATE public.profiles
SET kelas = 'Kelas A'
WHERE role = 'mahasiswa' AND (kelas IS NULL OR TRIM(kelas) = '');

-- 3. Update trigger handle_new_user agar ikut menyimpan kelas
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, nim, prodi, kelas, role, is_active)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1)),
    NULLIF(NEW.raw_user_meta_data->>'nim', ''),
    NULLIF(NEW.raw_user_meta_data->>'prodi', ''),
    NULLIF(NEW.raw_user_meta_data->>'kelas', ''),
    COALESCE((NEW.raw_user_meta_data->>'role')::user_role, 'mahasiswa'),
    TRUE
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

-- 4. Tambah kolom kelas pada courses & ubah UNIQUE(code) menjadi UNIQUE(code, kelas)
ALTER TABLE public.courses
  ADD COLUMN IF NOT EXISTS kelas TEXT NOT NULL DEFAULT 'Kelas A';

ALTER TABLE public.courses
  DROP CONSTRAINT IF EXISTS courses_code_key;

DO $$ BEGIN
  ALTER TABLE public.courses
    ADD CONSTRAINT courses_code_kelas_unique UNIQUE (code, kelas);
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- 5. Tabel many-to-many course_dosens (1 Matakuliah bisa diampu lebih dari 1 dosen)
CREATE TABLE IF NOT EXISTS public.course_dosens (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  course_id UUID NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  dosen_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(course_id, dosen_id)
);

-- Migrasi dosen_id yang sudah ada pada courses ke course_dosens
INSERT INTO public.course_dosens (course_id, dosen_id)
SELECT id, dosen_id FROM public.courses WHERE dosen_id IS NOT NULL
ON CONFLICT (course_id, dosen_id) DO NOTHING;

-- 6. Update fungsi is_course_dosen agar mendukung multi-dosen (course_dosens)
CREATE OR REPLACE FUNCTION public.is_course_dosen(p_course_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.courses WHERE id = p_course_id AND dosen_id = auth.uid()
  ) OR EXISTS (
    SELECT 1 FROM public.course_dosens WHERE course_id = p_course_id AND dosen_id = auth.uid()
  );
$$;

-- 7. Update policy SELECT pada courses agar semua dosen di course_dosens bisa melihat matkulnya
DROP POLICY IF EXISTS "Courses readable by super_admin, assigned dosen, or enrolled students" ON public.courses;
CREATE POLICY "Courses readable by super_admin, assigned dosen, or enrolled students"
  ON public.courses FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR public.is_course_dosen(id)
    OR public.is_enrolled(id)
  );

-- 8. RLS pada course_dosens
ALTER TABLE public.course_dosens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Course dosens readable by authenticated users" ON public.course_dosens;
CREATE POLICY "Course dosens readable by authenticated users"
  ON public.course_dosens FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Super admin can manage course dosens" ON public.course_dosens;
CREATE POLICY "Super admin can manage course dosens"
  ON public.course_dosens FOR ALL TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- 9. GRANT untuk tabel baru
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated, service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;
GRANT ALL ON ALL ROUTINES IN SCHEMA public TO authenticated, service_role;
