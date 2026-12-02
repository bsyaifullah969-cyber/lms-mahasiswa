"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import type { Course, Profile } from "@/types/database";
import {
  PlusCircle,
  Trash2,
  ExternalLink,
  Loader2,
  CheckCircle2,
  AlertCircle,
  UserCheck,
  Search,
  Pencil,
  Save,
  X,
} from "lucide-react";

interface Props {
  initialCourses: Course[];
  dosenList: Pick<Profile, "id" | "full_name" | "email" | "role">[];
  studentsList: Profile[];
}

function getCourseDosenIds(c: Course): string[] {
  const fromJoin = (c.course_dosens || []).map((cd) => cd.dosen_id);
  if (fromJoin.length > 0) return Array.from(new Set(fromJoin));
  return c.dosen_id ? [c.dosen_id] : [];
}

function getCourseDosenNames(c: Course): string {
  const names: string[] = [];
  if (Array.isArray(c.course_dosens) && c.course_dosens.length > 0) {
    c.course_dosens.forEach((cd) => {
      const d = Array.isArray(cd.dosen) ? cd.dosen[0] : cd.dosen;
      if (d?.full_name) names.push(d.full_name);
    });
  }
  if (names.length === 0) {
    const primary = Array.isArray(c.dosen) ? c.dosen[0] : c.dosen;
    if (primary?.full_name) names.push(primary.full_name);
  }
  return names.length > 0 ? names.join(", ") : "-";
}

export default function AdminCoursesClient({
  initialCourses,
  dosenList,
  studentsList,
}: Props) {
  const router = useRouter();
  const [courses, setCourses] = useState<Course[]>(initialCourses);

  // Form Buat Matakuliah Baru
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [kelas, setKelas] = useState("Kelas A");
  const [semester, setSemester] = useState("Ganjil 2026/2027");
  const [selectedDosenIds, setSelectedDosenIds] = useState<string[]>(
    dosenList[0]?.id ? [dosenList[0].id] : []
  );
  const [description, setDescription] = useState("");
  const [enableNetSim, setEnableNetSim] = useState(false);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(
    null
  );

  // Modal Edit Matakuliah
  const [editingCourse, setEditingCourse] = useState<Course | null>(null);
  const [editCode, setEditCode] = useState("");
  const [editName, setEditName] = useState("");
  const [editKelas, setEditKelas] = useState("Kelas A");
  const [editSemester, setEditSemester] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [editEnableNetSim, setEditEnableNetSim] = useState(false);
  const [editDosenIds, setEditDosenIds] = useState<string[]>([]);
  const [editSaving, setEditSaving] = useState(false);

  // State Bulk Enroll Mahasiswa (Database) ke Beberapa Matakuliah
  const [studentSearch, setStudentSearch] = useState("");
  const [prodiFilter, setProdiFilter] = useState("all");
  const [kelasFilter, setKelasFilter] = useState("all");
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [selectedCourseIds, setSelectedCourseIds] = useState<string[]>([]);
  const [enrollLoading, setEnrollLoading] = useState(false);
  const [enrollFeedback, setEnrollFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const uniqueProdi = Array.from(
    new Set(
      studentsList
        .map((s) => s.prodi)
        .filter((p): p is string => !!p && p.trim().length > 0)
    )
  ).sort();

  const uniqueKelas = Array.from(
    new Set(
      studentsList
        .map((s) => s.kelas)
        .filter((k): k is string => !!k && k.trim().length > 0)
    )
  ).sort();

  function toggleCreateDosen(id: string) {
    setSelectedDosenIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function toggleEditDosen(id: string) {
    setEditDosenIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  async function handleCreateCourse(e: React.FormEvent) {
    e.preventDefault();
    if (selectedDosenIds.length === 0) {
      setFeedback({ type: "error", text: "Pilih minimal 1 dosen pengampu." });
      return;
    }

    setLoading(true);
    setFeedback(null);

    const supabase = createClient();
    const primaryDosenId = selectedDosenIds[0] || null;

    const { data: created, error } = await supabase
      .from("courses")
      .insert({
        code: code.trim().toUpperCase(),
        name: name.trim(),
        kelas: kelas.trim() || "Kelas A",
        semester: semester.trim(),
        dosen_id: primaryDosenId,
        description: description.trim() || null,
        enable_network_sim:
          enableNetSim || name.trim().toLowerCase().includes("jaringan"),
      })
      .select("id")
      .single();

    if (error || !created) {
      setLoading(false);
      setFeedback({
        type: "error",
        text: error?.message.includes("unique")
          ? "Kombinasi Kode Matakuliah dan Kelas tersebut sudah ada. Gunakan kelas yang berbeda."
          : error?.message || "Gagal menambah matakuliah.",
      });
      return;
    }

    // Simpan semua dosen pengampu di course_dosens
    const cdRows = selectedDosenIds.map((dosen_id) => ({
      course_id: created.id,
      dosen_id,
    }));
    await supabase
      .from("course_dosens")
      .upsert(cdRows, { onConflict: "course_id,dosen_id" });

    // Fetch ulang dengan relasi dosen & course_dosens
    const { data: fullCourse } = await supabase
      .from("courses")
      .select(
        "*, dosen:profiles!courses_dosen_id_fkey(id, full_name, email), course_dosens(dosen_id, dosen:profiles!course_dosens_dosen_id_fkey(id, full_name, email))"
      )
      .eq("id", created.id)
      .single();

    setLoading(false);
    if (fullCourse) {
      setCourses((prev) => [fullCourse as Course, ...prev]);
    }
    setCode("");
    setName("");
    setDescription("");
    setEnableNetSim(false);
    setFeedback({ type: "success", text: "Matakuliah berhasil ditambahkan!" });
    router.refresh();
  }

  function openEditModal(c: Course) {
    setEditingCourse(c);
    setEditCode(c.code);
    setEditName(c.name);
    setEditKelas(c.kelas || "Kelas A");
    setEditSemester(c.semester || "");
    setEditDesc(c.description || "");
    setEditEnableNetSim(!!c.enable_network_sim);
    setEditDosenIds(getCourseDosenIds(c));
  }

  async function handleSaveEditCourse(e: React.FormEvent) {
    e.preventDefault();
    if (!editingCourse) return;
    if (editDosenIds.length === 0) {
      alert("Pilih minimal 1 dosen pengampu.");
      return;
    }

    setEditSaving(true);
    const supabase = createClient();

    const { error } = await supabase
      .from("courses")
      .update({
        code: editCode.trim().toUpperCase(),
        name: editName.trim(),
        kelas: editKelas.trim() || "Kelas A",
        semester: editSemester.trim() || null,
        description: editDesc.trim() || null,
        enable_network_sim: editEnableNetSim,
        dosen_id: editDosenIds[0] || null,
      })
      .eq("id", editingCourse.id);

    if (error) {
      setEditSaving(false);
      alert(
        error.message.includes("unique")
          ? "Kombinasi Kode Matakuliah dan Kelas tersebut sudah digunakan."
          : error.message
      );
      return;
    }

    // Sinkronkan course_dosens (hapus yang lama, masukkan yang baru)
    await supabase.from("course_dosens").delete().eq("course_id", editingCourse.id);
    const cdRows = editDosenIds.map((dosen_id) => ({
      course_id: editingCourse.id,
      dosen_id,
    }));
    await supabase.from("course_dosens").insert(cdRows);

    const { data: refreshed } = await supabase
      .from("courses")
      .select(
        "*, dosen:profiles!courses_dosen_id_fkey(id, full_name, email), course_dosens(dosen_id, dosen:profiles!course_dosens_dosen_id_fkey(id, full_name, email))"
      )
      .eq("id", editingCourse.id)
      .single();

    setEditSaving(false);
    if (refreshed) {
      setCourses((prev) =>
        prev.map((c) => (c.id === editingCourse.id ? (refreshed as Course) : c))
      );
    }
    setEditingCourse(null);
    setFeedback({ type: "success", text: `Matakuliah "${editName}" berhasil diperbarui.` });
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
    setSelectedCourseIds((prev) => prev.filter((cid) => cid !== id));
    router.refresh();
  }

  // --- HANDLERS BULK ENROLL ---
  const filteredStudents = studentsList.filter((s) => {
    const matchProdi = prodiFilter === "all" || (s.prodi || "") === prodiFilter;
    const matchKelas = kelasFilter === "all" || (s.kelas || "") === kelasFilter;
    const q = studentSearch.trim().toLowerCase();
    const matchSearch =
      !q ||
      s.full_name.toLowerCase().includes(q) ||
      (s.nim && s.nim.toLowerCase().includes(q)) ||
      s.email.toLowerCase().includes(q);
    return matchProdi && matchKelas && matchSearch;
  });

  function toggleStudent(id: string) {
    setSelectedStudentIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function toggleCourse(id: string) {
    setSelectedCourseIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function toggleAllFilteredStudents() {
    const filteredIds = filteredStudents.map((s) => s.id);
    const allSelected =
      filteredIds.length > 0 && filteredIds.every((id) => selectedStudentIds.includes(id));
    if (allSelected) {
      setSelectedStudentIds((prev) => prev.filter((id) => !filteredIds.includes(id)));
    } else {
      setSelectedStudentIds((prev) => Array.from(new Set([...prev, ...filteredIds])));
    }
  }

  function toggleAllCourses() {
    if (selectedCourseIds.length === courses.length) {
      setSelectedCourseIds([]);
    } else {
      setSelectedCourseIds(courses.map((c) => c.id));
    }
  }

  async function handleBulkEnroll() {
    if (selectedStudentIds.length === 0 || selectedCourseIds.length === 0) {
      setEnrollFeedback({
        type: "error",
        text: "Pilih minimal 1 mahasiswa dan 1 matakuliah terlebih dahulu.",
      });
      return;
    }

    setEnrollLoading(true);
    setEnrollFeedback(null);

    const supabase = createClient();
    const rows: { course_id: string; student_id: string }[] = [];
    for (const course_id of selectedCourseIds) {
      for (const student_id of selectedStudentIds) {
        rows.push({ course_id, student_id });
      }
    }

    const { error } = await supabase
      .from("enrollments")
      .upsert(rows, { onConflict: "course_id,student_id" });

    setEnrollLoading(false);

    if (error) {
      setEnrollFeedback({ type: "error", text: "Gagal mendaftarkan: " + error.message });
      return;
    }

    setEnrollFeedback({
      type: "success",
      text: `Berhasil mendaftarkan ${selectedStudentIds.length} mahasiswa ke ${selectedCourseIds.length} matakuliah (${rows.length} relasi pendaftaran diproses).`,
    });
    setSelectedStudentIds([]);
    setSelectedCourseIds([]);
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Kelola Matakuliah</h1>
        <p className="text-sm text-slate-500">
          Tambahkan &amp; edit matakuliah (kode boleh sama untuk kelas berbeda), tetapkan 1 atau lebih dosen pengampu, dan daftarkan mahasiswa ke beberapa matakuliah.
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
              Kode Matakuliah (boleh sama jika kelas berbeda)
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
              Kelas
            </label>
            <input
              type="text"
              required
              value={kelas}
              onChange={(e) => setKelas(e.target.value)}
              placeholder="Contoh: Kelas A"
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
            <label className="block text-xs font-medium text-slate-700 mb-1">Semester</label>
            <input
              type="text"
              value={semester}
              onChange={(e) => setSemester(e.target.value)}
              placeholder="Ganjil 2026/2027"
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>

          {/* Multi-Dosen Selector */}
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Dosen Pengampu (dapat memilih lebih dari 1 dosen) — terpilih:{" "}
              <strong>{selectedDosenIds.length}</strong>
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-40 overflow-y-auto p-3 rounded-xl border border-slate-200 bg-slate-50">
              {dosenList.map((d) => {
                const checked = selectedDosenIds.includes(d.id);
                return (
                  <label
                    key={d.id}
                    className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs cursor-pointer transition ${
                      checked
                        ? "bg-indigo-50 border-indigo-400 text-indigo-900 font-semibold"
                        : "bg-white border-slate-200 text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleCreateDosen(d.id)}
                      className="accent-indigo-600"
                    />
                    <span className="truncate">{d.full_name}</span>
                  </label>
                );
              })}
            </div>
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

          <div className="md:col-span-2">
            <label className="inline-flex items-center gap-2.5 text-xs font-medium text-slate-700 cursor-pointer bg-cyan-50 border border-cyan-200 px-3.5 py-2.5 rounded-xl">
              <input
                type="checkbox"
                checked={enableNetSim || name.toLowerCase().includes("jaringan")}
                onChange={(e) => setEnableNetSim(e.target.checked)}
                className="accent-cyan-600"
              />
              <span>
                <strong>Aktifkan Modul Simulasi Jaringan (Packet Tracer Web)</strong> untuk matakuliah ini
              </span>
            </label>
          </div>

          <div className="md:col-span-2 flex justify-end">
            <button
              type="submit"
              disabled={loading}
              className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-sm font-semibold flex items-center gap-2 cursor-pointer"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <PlusCircle className="w-4 h-4" />
              )}
              Simpan Matakuliah
            </button>
          </div>
        </form>
      </div>

      {/* Modal Edit Matakuliah */}
      {editingCourse && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEditCourse}
            className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-bold text-slate-900">Edit Matakuliah</h3>
              <button
                type="button"
                onClick={() => setEditingCourse(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Kode Matakuliah
                </label>
                <input
                  type="text"
                  required
                  value={editCode}
                  onChange={(e) => setEditCode(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Kelas</label>
                <input
                  type="text"
                  required
                  value={editKelas}
                  onChange={(e) => setEditKelas(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nama Matakuliah
                </label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Semester</label>
                <input
                  type="text"
                  value={editSemester}
                  onChange={(e) => setEditSemester(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Dosen Pengampu ({editDosenIds.length} dipilih)
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto p-3 rounded-xl border border-slate-200 bg-slate-50">
                  {dosenList.map((d) => {
                    const checked = editDosenIds.includes(d.id);
                    return (
                      <label
                        key={d.id}
                        className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs cursor-pointer ${
                          checked
                            ? "bg-indigo-50 border-indigo-400 text-indigo-900 font-semibold"
                            : "bg-white border-slate-200 text-slate-700"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleEditDosen(d.id)}
                          className="accent-indigo-600"
                        />
                        <span className="truncate">{d.full_name}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Deskripsi
                </label>
                <textarea
                  rows={2}
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="inline-flex items-center gap-2.5 text-xs font-medium text-slate-700 cursor-pointer bg-cyan-50 border border-cyan-200 px-3 py-2 rounded-xl w-full">
                  <input
                    type="checkbox"
                    checked={editEnableNetSim}
                    onChange={(e) => setEditEnableNetSim(e.target.checked)}
                    className="accent-cyan-600"
                  />
                  <span>
                    <strong>Aktifkan Modul Simulasi Jaringan (Packet Tracer Web)</strong>
                  </span>
                </label>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setEditingCourse(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={editSaving}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {editSaving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                Simpan Perubahan
              </button>
            </div>
          </form>
        </div>
      )}

      {/* PANEL DAFTARKAN MAHASISWA DATABASE KE BEBERAPA MATAKULIAH */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="font-semibold text-slate-900 flex items-center gap-2">
              <UserCheck className="w-5 h-5 text-emerald-600" />
              Daftarkan Mahasiswa (Database) ke Beberapa Matakuliah
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Filter berdasarkan Prodi atau Kelas, pilih mahasiswa, lalu pilih matakuliah tujuannya.
            </p>
          </div>
          <button
            type="button"
            onClick={handleBulkEnroll}
            disabled={
              enrollLoading ||
              selectedStudentIds.length === 0 ||
              selectedCourseIds.length === 0
            }
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold shrink-0 cursor-pointer"
          >
            {enrollLoading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <UserCheck className="w-4 h-4" />
            )}
            Daftarkan ({selectedStudentIds.length} Mhs → {selectedCourseIds.length} Matkul)
          </button>
        </div>

        {enrollFeedback && (
          <div
            className={`p-3.5 rounded-xl text-sm flex items-center gap-2 ${
              enrollFeedback.type === "success"
                ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                : "bg-red-50 text-red-700 border border-red-200"
            }`}
          >
            {enrollFeedback.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            {enrollFeedback.text}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Kolom Kiri: Pilih Mahasiswa */}
          <div className="border border-slate-200 rounded-xl overflow-hidden flex flex-col">
            <div className="p-3 bg-slate-50 border-b border-slate-200 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700 uppercase">
                  1. Pilih Mahasiswa ({selectedStudentIds.length}/{studentsList.length})
                </span>
                <button
                  type="button"
                  onClick={toggleAllFilteredStudents}
                  className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 cursor-pointer"
                >
                  Pilih / Batal Semua
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                <div className="relative flex-1 min-w-[140px]">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={studentSearch}
                    onChange={(e) => setStudentSearch(e.target.value)}
                    placeholder="Cari nama / NIM..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                  />
                </div>
                <select
                  value={prodiFilter}
                  onChange={(e) => setProdiFilter(e.target.value)}
                  className="px-2 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                >
                  <option value="all">Semua Prodi</option>
                  {uniqueProdi.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
                <select
                  value={kelasFilter}
                  onChange={(e) => setKelasFilter(e.target.value)}
                  className="px-2 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                >
                  <option value="all">Semua Kelas</option>
                  {uniqueKelas.map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="max-h-60 overflow-y-auto divide-y divide-slate-100">
              {filteredStudents.length === 0 ? (
                <p className="p-4 text-xs text-slate-500 text-center">
                  Belum ada data mahasiswa yang cocok.
                </p>
              ) : (
                filteredStudents.map((s) => {
                  const checked = selectedStudentIds.includes(s.id);
                  return (
                    <label
                      key={s.id}
                      className={`flex items-center gap-3 px-3.5 py-2.5 text-xs cursor-pointer hover:bg-slate-50 ${
                        checked ? "bg-indigo-50/60" : ""
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleStudent(s.id)}
                        className="accent-indigo-600 rounded"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="font-semibold text-slate-900 truncate">{s.full_name}</p>
                          <div className="flex gap-1 shrink-0">
                            {s.kelas && (
                              <span className="px-1.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-semibold">
                                {s.kelas}
                              </span>
                            )}
                            {s.prodi && (
                              <span className="px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-medium">
                                {s.prodi}
                              </span>
                            )}
                          </div>
                        </div>
                        <p className="text-slate-500 font-mono text-[11px] truncate">
                          {s.nim ? `NIM: ${s.nim}` : s.email}
                        </p>
                      </div>
                    </label>
                  );
                })
              )}
            </div>
          </div>

          {/* Kolom Kanan: Pilih Beberapa Matakuliah */}
          <div className="border border-slate-200 rounded-xl overflow-hidden flex flex-col">
            <div className="p-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700 uppercase">
                2. Pilih Matakuliah Tujuan ({selectedCourseIds.length}/{courses.length})
              </span>
              <button
                type="button"
                onClick={toggleAllCourses}
                className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 cursor-pointer"
              >
                Pilih / Batal Semua
              </button>
            </div>
            <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
              {courses.length === 0 ? (
                <p className="p-4 text-xs text-slate-500 text-center">
                  Belum ada matakuliah.
                </p>
              ) : (
                courses.map((c) => {
                  const checked = selectedCourseIds.includes(c.id);
                  return (
                    <label
                      key={c.id}
                      className={`flex items-center gap-3 px-3.5 py-2.5 text-xs cursor-pointer hover:bg-slate-50 ${
                        checked ? "bg-emerald-50/60" : ""
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleCourse(c.id)}
                        className="accent-emerald-600 rounded"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-slate-900 truncate">
                          <span className="font-mono text-indigo-700 mr-1.5">{c.code}</span>
                          {c.name}
                          <span className="ml-1.5 px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px]">
                            {c.kelas || "Kelas A"}
                          </span>
                        </p>
                        <p className="text-slate-500 text-[11px] truncate">
                          Dosen: {getCourseDosenNames(c)} · {c.semester || "-"}
                        </p>
                      </div>
                    </label>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Daftar Matakuliah */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">Kode &amp; Kelas</th>
                <th className="px-4 py-3">Matakuliah</th>
                <th className="px-4 py-3">Dosen Pengampu</th>
                <th className="px-4 py-3">Semester</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {courses.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3.5 whitespace-nowrap">
                    <span className="font-mono font-semibold text-indigo-700">{c.code}</span>
                    <span className="ml-2 px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-semibold">
                      {c.kelas || "Kelas A"}
                    </span>
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="flex items-center gap-2">
                      <p className="font-medium text-slate-900">{c.name}</p>
                      {c.enable_network_sim && (
                        <span className="px-2 py-0.5 rounded-full bg-cyan-50 text-cyan-800 text-[10px] font-bold">
                          Lab Jaringan
                        </span>
                      )}
                    </div>
                    {c.description && (
                      <p className="text-xs text-slate-500 line-clamp-1">{c.description}</p>
                    )}
                  </td>
                  <td className="px-4 py-3.5 text-slate-700 text-xs">
                    {getCourseDosenNames(c)}
                  </td>
                  <td className="px-4 py-3.5 text-slate-600 text-xs">{c.semester || "-"}</td>
                  <td className="px-4 py-3.5 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1">
                      <Link
                        href={`/courses/${c.id}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-indigo-600 hover:bg-indigo-50"
                      >
                        Buka <ExternalLink className="w-3.5 h-3.5" />
                      </Link>
                      <button
                        onClick={() => openEditModal(c)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 cursor-pointer"
                        title="Edit matakuliah"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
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
              ))}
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
