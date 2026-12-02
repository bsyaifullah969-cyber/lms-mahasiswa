import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import AdminCoursesClient from "@/components/AdminCoursesClient";
import type { Course, Profile } from "@/types/database";

export default async function AdminCoursesPage() {
  await requireProfile(["super_admin"]);
  const supabase = await createClient();

  const [{ data: courses }, { data: dosenList }, { data: studentsList }] =
    await Promise.all([
      supabase
        .from("courses")
        .select(
          "*, dosen:profiles!courses_dosen_id_fkey(id, full_name, email), course_dosens(dosen_id, dosen:profiles!course_dosens_dosen_id_fkey(id, full_name, email))"
        )
        .order("created_at", { ascending: false }),
      supabase
        .from("profiles")
        .select("id, full_name, email, role")
        .in("role", ["dosen", "super_admin"])
        .order("full_name"),
      supabase
        .from("profiles")
        .select("id, full_name, email, nim, prodi, kelas, role, is_active, created_at")
        .eq("role", "mahasiswa")
        .order("nim", { ascending: true }),
    ]);

  return (
    <AdminCoursesClient
      initialCourses={(courses as Course[]) || []}
      dosenList={(dosenList as Pick<Profile, "id" | "full_name" | "email" | "role">[]) || []}
      studentsList={(studentsList as Profile[]) || []}
    />
  );
}
