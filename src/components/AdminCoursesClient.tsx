"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import type { Course, Profile } from "@/types/database";
import { PlusCircle, Trash2, ExternalLink, Loader2, CheckCircle2, AlertCircle } from "lucide-react";

interface Props {
  initialCourses: Course[];
  dosenList: Pick<Profile, "id" | "full_name" | "email" | "role">[];
}

export default function AdminCoursesClient({ initialCourses, dosenList }: Props) {
  const router = useRouter();
  const [courses, setCourses] = useState<Course[]>(initialCourses);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [semester, setSemester] = useState("Ganjil 2026/2027");
  const [dosenId, setDosenId] = useState(dosenList[0]?.id || "");
  const [description, setDescription] = useState("");
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(
    null
  );

  async function handleCreateCourse(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setFeedback(null);

    const supabase = createClient();
    const { data, error } = await supabase
      .from("courses")
      .insert({
        code: code.trim().toUpperCase(),
        name: name.trim(),
        semester: semester.trim(),
        dosen_id: dosenId || null,
        description: description.trim() || null,
      })
      .select("*, dosen:profiles!courses_dosen_id_fkey(id, full_name, email)")
      .single();

    setLoading(false);

    if (error) {
      setFeedback({ type: "error", text: error.message });
      return;
    }

    setCourses((prev) => [data as Course, ...prev]);
    setCode("");
    setName("");
    setDescription("");
    setFeedback({ type: "success", text: "Matakuliah berhasil ditambahkan!" });
    router.refresh();
  }

  async function handleDelete(id: string, courseName: string) {
    if (!confirm(`Hapus matakuliah "${courseName}" beserta seluruh materi & soalnya?`)) return;
    const supabase = createClient();
    const { error } = await supabase.from("courses").delete().eq("id", id);
    if (error) {
      alert(error.message);
      return;
    }
    setCourses((prev) => prev.filter((c) => c.id !== id));
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Kelola Matakuliah</h1>
        <p className="text-sm text-slate-500">
          Super Admin dapat menambahkan matakuliah dan menetapkan dosen pengampunya.
        </p>
      </div>

      {/* Form Input Matakuliah */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs">
        <h2 className="font-semibold text-slate-900 flex items-center gap-2 mb-4">
          <PlusCircle className="w-5 h-5 text-indigo-600" />
          Input Matakuliah &amp; Dosen Pengampu
        </h2>

        {feedback && (
          <div
            className={`mb-4 p-3.5 rounded-xl text-sm flex items-center gap-2 ${
              feedback.type === "success"
                ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                : "bg-red-50 text-red-700 border border-red-200"
            }`}
          >
            {feedback.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            {feedback.text}
          </div>
        )}

        <form onSubmit={handleCreateCourse} className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Kode Matakuliah
            </label>
            <input
              type="text"
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="Contoh: TIF301"
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Nama Matakuliah
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Jaringan Komputer"
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Dosen Pengampu
            </label>
            <select
              required
              value={dosenId}
              onChange={(e) => setDosenId(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
            >
              <option value="">-- Pilih Dosen --</option>
              {dosenList.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.full_name} ({d.email})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Semester</label>
            <input
              type="text"
              value={semester}
              onChange={(e) => setSemester(e.target.value)}
              placeholder="Ganjil 2026/2027"
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Deskripsi (Opsional)
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ringkasan capaian pembelajaran matakuliah..."
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>

          <div className="md:col-span-2 flex justify-end">
            <button
              type="submit"
              disabled={loading}
              className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-sm font-semibold flex items-center gap-2 cursor-pointer"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <PlusCircle className="w-4 h-4" />}
              Simpan Matakuliah
            </button>
          </div>
        </form>
      </div>

      {/* Daftar Matakuliah */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-5 py-3">Kode</th>
                <th className="px-5 py-3">Matakuliah</th>
                <th className="px-5 py-3">Dosen Pengampu</th>
                <th className="px-5 py-3">Semester</th>
                <th className="px-5 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {courses.map((c) => {
                const dosenObj = Array.isArray(c.dosen) ? c.dosen[0] : c.dosen;
                return (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="px-5 py-3.5 font-mono font-semibold text-indigo-700">
                      {c.code}
                    </td>
                    <td className="px-5 py-3.5">
                      <p className="font-medium text-slate-900">{c.name}</p>
                      {c.description && (
                        <p className="text-xs text-slate-500 line-clamp-1">{c.description}</p>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-slate-700">
                      {dosenObj?.full_name || "-"}
                    </td>
                    <td className="px-5 py-3.5 text-slate-600">{c.semester || "-"}</td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <Link
                          href={`/courses/${c.id}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-indigo-600 hover:bg-indigo-50"
                        >
                          Buka <ExternalLink className="w-3.5 h-3.5" />
                        </Link>
                        <button
                          onClick={() => handleDelete(c.id, c.name)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                          title="Hapus matakuliah"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {courses.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-slate-500">
                    Belum ada matakuliah. Silakan tambahkan di atas.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
