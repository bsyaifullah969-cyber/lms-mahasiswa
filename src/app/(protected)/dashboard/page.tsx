import Link from "next/link";
import { requireProfile, roleLabel } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import {
  BookOpen,
  Users,
  ClipboardList,
  Clock,
  ArrowRight,
  FolderKanban,
  UserPlus,
} from "lucide-react";

export default async function DashboardPage() {
  const profile = await requireProfile();
  const supabase = await createClient();

  const isSuperAdmin = profile.role === "super_admin";
  const isDosen = profile.role === "dosen";

  // Jalankan seluruh query dashboard secara paralel (menghilangkan waterfall!)
  const [coursesRes, assessmentsRes, totalUsersRes, totalDosenRes, totalMhsRes] =
    await Promise.all([
      supabase
        .from("courses")
        .select("id, code, name, semester, dosen:profiles!courses_dosen_id_fkey(full_name)")
        .order("created_at", { ascending: false })
        .limit(6),
      supabase
        .from("assessments")
        .select("id, title, type, due_date, course_id, course:courses(name, code)")
        .gte("due_date", new Date().toISOString())
        .order("due_date", { ascending: true })
        .limit(5),
      isSuperAdmin
        ? supabase.from("profiles").select("id", { count: "exact", head: true })
        : Promise.resolve({ count: 0 }),
      isSuperAdmin
        ? supabase
            .from("profiles")
            .select("id", { count: "exact", head: true })
            .eq("role", "dosen")
        : Promise.resolve({ count: 0 }),
      isSuperAdmin
        ? supabase
            .from("profiles")
            .select("id", { count: "exact", head: true })
            .eq("role", "mahasiswa")
        : Promise.resolve({ count: 0 }),
    ]);

  const courses = coursesRes.data;
  const assessments = assessmentsRes.data;
  const totalUsers = totalUsersRes.count || 0;
  const totalDosen = totalDosenRes.count || 0;
  const totalMahasiswa = totalMhsRes.count || 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Selamat Datang, {profile.full_name}
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Anda login sebagai <span className="font-semibold text-indigo-600">{roleLabel(profile.role)}</span>
            {profile.nim ? ` · NIM ${profile.nim}` : ""}
          </p>
        </div>

        {isSuperAdmin && (
          <div className="flex flex-wrap gap-2">
            <Link
              href="/admin/courses"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium transition"
            >
              <FolderKanban className="w-4 h-4" />
              Input Matakuliah
            </Link>
            <Link
              href="/admin/users"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-sm font-medium transition"
            >
              <UserPlus className="w-4 h-4" />
              Buat User
            </Link>
          </div>
        )}
      </div>

      {/* Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between">
            <p className="text-sm font-medium text-slate-500">
              {isSuperAdmin
                ? "Total Matakuliah"
                : isDosen
                ? "Matakuliah Diampu"
                : "Matakuliah Diikuti"}
            </p>
            <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <BookOpen className="w-5 h-5" />
            </div>
          </div>
          <p className="text-3xl font-bold text-slate-900 mt-3">{courses?.length || 0}</p>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between">
            <p className="text-sm font-medium text-slate-500">Asesmen Aktif</p>
            <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <ClipboardList className="w-5 h-5" />
            </div>
          </div>
          <p className="text-3xl font-bold text-slate-900 mt-3">
            {assessments?.length || 0}
          </p>
        </div>

        {isSuperAdmin && (
          <>
            <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-slate-500">Total Dosen</p>
                <div className="w-9 h-9 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center">
                  <Users className="w-5 h-5" />
                </div>
              </div>
              <p className="text-3xl font-bold text-slate-900 mt-3">{totalDosen}</p>
            </div>

            <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-slate-500">Total Mahasiswa</p>
                <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                  <Users className="w-5 h-5" />
                </div>
              </div>
              <p className="text-3xl font-bold text-slate-900 mt-3">
                {totalMahasiswa}
                <span className="text-xs font-normal text-slate-400 ml-1.5">
                  ({totalUsers} user)
                </span>
              </p>
            </div>
          </>
        )}
      </div>

      {/* Two Column Content */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Daftar Matakuliah */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="font-semibold text-slate-900">Matakuliah Anda</h2>
            <Link
              href="/courses"
              className="text-xs font-medium text-indigo-600 hover:text-indigo-700 inline-flex items-center gap-1"
            >
              Lihat Semua <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          <div className="divide-y divide-slate-100">
            {!courses || courses.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                Belum ada matakuliah yang tersedia.
              </div>
            ) : (
              courses.map((course) => {
                const dosenObj = Array.isArray(course.dosen)
                  ? course.dosen[0]
                  : course.dosen;
                return (
                  <Link
                    key={course.id}
                    href={`/courses/${course.id}`}
                    className="flex items-center justify-between px-5 py-4 hover:bg-slate-50 transition"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 text-xs font-semibold">
                          {course.code}
                        </span>
                        <h3 className="font-medium text-slate-900">{course.name}</h3>
                      </div>
                      <p className="text-xs text-slate-500 mt-1">
                        Dosen: {dosenObj?.full_name || "Belum ditentukan"} ·{" "}
                        {course.semester || "-"}
                      </p>
                    </div>
                    <ArrowRight className="w-4 h-4 text-slate-400" />
                  </Link>
                );
              })
            )}
          </div>
        </div>

        {/* Tenggat Asesmen Terdekat */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
            <Clock className="w-4 h-4 text-amber-600" />
            <h2 className="font-semibold text-slate-900">Asesmen Aktif</h2>
          </div>
          <div className="divide-y divide-slate-100">
            {!assessments || assessments.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                Tidak ada asesmen mendatang.
              </div>
            ) : (
              assessments.map((item) => {
                const courseObj = Array.isArray(item.course)
                  ? item.course[0]
                  : item.course;
                return (
                  <Link
                    key={item.id}
                    href={`/courses/${item.course_id}`}
                    className="block px-5 py-3.5 hover:bg-slate-50 transition"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`px-2 py-0.5 text-[11px] font-medium rounded-full ${
                          item.type === "quiz"
                            ? "bg-indigo-50 text-indigo-700"
                            : "bg-emerald-50 text-emerald-700"
                        }`}
                      >
                        {item.type === "quiz" ? "Kuis / Soal" : "Penugasan"}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        {new Date(item.due_date).toLocaleDateString("id-ID", {
                          day: "numeric",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>
                    <p className="text-sm font-medium text-slate-900 mt-1.5">
                      {item.title}
                    </p>
                    <p className="text-xs text-slate-500">
                      {courseObj?.code} · {courseObj?.name}
                    </p>
                  </Link>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
