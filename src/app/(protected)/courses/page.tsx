import Link from "next/link";
import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { BookOpen, ArrowRight, User } from "lucide-react";

export default async function CoursesPage() {
  const profile = await requireProfile();
  const supabase = await createClient();

  const { data: courses } = await supabase
    .from("courses")
    .select(
      "*, dosen:profiles!courses_dosen_id_fkey(full_name, email), course_dosens(dosen_id, dosen:profiles!course_dosens_dosen_id_fkey(full_name))"
    )
    .order("created_at", { ascending: false });

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Matakuliah</h1>
          <p className="text-sm text-slate-500">
            {profile.role === "super_admin"
              ? "Semua matakuliah yang terdaftar di sistem."
              : profile.role === "dosen"
              ? "Matakuliah yang Anda ampu. Kelola materi, asesmen, soal, dan daftar mahasiswa."
              : "Matakuliah yang Anda ikuti. Akses materi, kerjakan soal, dan kumpulkan tugas."}
          </p>
        </div>
        {profile.role === "super_admin" && (
          <Link
            href="/admin/courses"
            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium"
          >
            + Tambah Matakuliah
          </Link>
        )}
      </div>

      {!courses || courses.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
          <BookOpen className="w-10 h-10 text-slate-300 mx-auto mb-3" />
          <p className="text-slate-700 font-medium">Belum ada matakuliah</p>
          <p className="text-sm text-slate-500 mt-1">
            {profile.role === "mahasiswa"
              ? "Hubungi dosen pengampu agar NIM Anda didaftarkan ke matakuliah."
              : "Hubungi Super Admin untuk menambahkan matakuliah."}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {courses.map((course) => {
            const dosenNames: string[] = [];
            if (Array.isArray(course.course_dosens) && course.course_dosens.length > 0) {
              course.course_dosens.forEach(
                (cd: { dosen?: { full_name?: string } | { full_name?: string }[] }) => {
                  const d = Array.isArray(cd.dosen) ? cd.dosen[0] : cd.dosen;
                  if (d?.full_name) dosenNames.push(d.full_name);
                }
              );
            }
            if (dosenNames.length === 0) {
              const primary = Array.isArray(course.dosen) ? course.dosen[0] : course.dosen;
              if (primary?.full_name) dosenNames.push(primary.full_name);
            }

            return (
              <Link
                key={course.id}
                href={`/courses/${course.id}`}
                className="group bg-white rounded-2xl border border-slate-200 p-5 shadow-xs hover:border-indigo-300 hover:shadow-md transition flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <div className="flex items-center gap-1.5">
                      <span className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 text-xs font-bold">
                        {course.code}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-semibold">
                        {course.kelas || "Kelas A"}
                      </span>
                    </div>
                    <span className="text-xs text-slate-500">
                      {course.semester || "-"}
                    </span>
                  </div>
                  <h2 className="text-lg font-bold text-slate-900 group-hover:text-indigo-700 transition">
                    {course.name}
                  </h2>
                  {course.description && (
                    <p className="text-sm text-slate-500 mt-1.5 line-clamp-2">
                      {course.description}
                    </p>
                  )}
                </div>

                <div className="mt-5 pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <User className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      {dosenNames.length > 0 ? dosenNames.join(", ") : "Belum ada dosen"}
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-1 text-indigo-600 font-semibold shrink-0 ml-2">
                    Buka <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
