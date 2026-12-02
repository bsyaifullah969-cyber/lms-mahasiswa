"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as XLSX from "xlsx";
import { createClient } from "@/lib/supabase/client";
import type {
  Assessment,
  AssessmentType,
  AssignmentSubmission,
  Course,
  Enrollment,
  Material,
  Profile,
  QuizAttempt,
} from "@/types/database";
import {
  ArrowLeft,
  BookOpen,
  ClipboardList,
  Users,
  FileText,
  Download,
  Upload,
  Plus,
  Trash2,
  ExternalLink,
  Clock,
  Play,
  History,
  FileSpreadsheet,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ListChecks,
  Lock,
  BarChart3,
} from "lucide-react";

interface Props {
  profile: Profile;
  course: Course;
  canManage: boolean;
  initialMaterials: Material[];
  initialAssessments: Assessment[];
  initialEnrollments: Enrollment[];
  myAttempts: QuizAttempt[];
  mySubmissions: AssignmentSubmission[];
  courseAttempts: QuizAttempt[];
  courseSubmissions: AssignmentSubmission[];
}

interface ParsedStudent {
  nama: string;
  nim: string;
}

interface ImportResult {
  nim: string;
  nama: string;
  email: string;
  defaultPassword: string;
  status: "created_and_enrolled" | "enrolled_existing" | "failed";
  error?: string;
}

export default function CourseDetailClient({
  profile,
  course,
  canManage,
  initialMaterials,
  initialAssessments,
  initialEnrollments,
  myAttempts,
  mySubmissions,
  courseAttempts,
  courseSubmissions,
}: Props) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<
    "materials" | "assessments" | "students" | "grades"
  >("materials");

  // State Materi
  const [materials, setMaterials] = useState<Material[]>(initialMaterials);
  const [matTitle, setMatTitle] = useState("");
  const [matDesc, setMatDesc] = useState("");
  const [matContent, setMatContent] = useState("");
  const [matUrl, setMatUrl] = useState("");
  const [matFile, setMatFile] = useState<File | null>(null);
  const [matLoading, setMatLoading] = useState(false);

  // State Asesmen
  const [assessments, setAssessments] = useState<Assessment[]>(initialAssessments);
  const [asTitle, setAsTitle] = useState("");
  const [asDesc, setAsDesc] = useState("");
  const [asType, setAsType] = useState<AssessmentType>("quiz");
  const [asDueDate, setAsDueDate] = useState("");
  const [asDuration, setAsDuration] = useState("60");
  const [asLoading, setAsLoading] = useState(false);

  // State Mahasiswa & Excel Import
  const [enrollments, setEnrollments] = useState<Enrollment[]>(initialEnrollments);
  const [parsedStudents, setParsedStudents] = useState<ParsedStudent[]>([]);
  const [importLoading, setImportLoading] = useState(false);
  const [importResults, setImportResults] = useState<ImportResult[] | null>(null);
  const [importMessage, setImportMessage] = useState<string | null>(null);

  const dosenObj = Array.isArray(course.dosen) ? course.dosen[0] : course.dosen;

  // --- HANDLERS MATERI ---
  async function handleAddMaterial(e: React.FormEvent) {
    e.preventDefault();
    setMatLoading(true);
    const supabase = createClient();

    let fileUrl: string | null = null;
    let fileName: string | null = null;

    if (matFile) {
      const safeName = `${course.id}/${Date.now()}_${matFile.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
      const { error: uploadErr } = await supabase.storage
        .from("materials")
        .upload(safeName, matFile);
      if (uploadErr) {
        alert("Gagal upload file materi: " + uploadErr.message);
        setMatLoading(false);
        return;
      }
      const { data: pub } = supabase.storage.from("materials").getPublicUrl(safeName);
      fileUrl = pub.publicUrl;
      fileName = matFile.name;
    }

    const { data, error } = await supabase
      .from("materials")
      .insert({
        course_id: course.id,
        title: matTitle.trim(),
        description: matDesc.trim() || null,
        content: matContent.trim() || null,
        external_url: matUrl.trim() || null,
        file_url: fileUrl,
        file_name: fileName,
        created_by: profile.id,
      })
      .select()
      .single();

    setMatLoading(false);
    if (error) {
      alert("Gagal menyimpan materi: " + error.message);
      return;
    }

    setMaterials((prev) => [data as Material, ...prev]);
    setMatTitle("");
    setMatDesc("");
    setMatContent("");
    setMatUrl("");
    setMatFile(null);
    router.refresh();
  }

  async function handleDeleteMaterial(id: string) {
    if (!confirm("Hapus materi ini?")) return;
    const supabase = createClient();
    const { error } = await supabase.from("materials").delete().eq("id", id);
    if (error) {
      alert(error.message);
      return;
    }
    setMaterials((prev) => prev.filter((m) => m.id !== id));
  }

  // --- HANDLERS ASESMEN ---
  async function handleAddAssessment(e: React.FormEvent) {
    e.preventDefault();
    if (!asDueDate) {
      alert("Tenggat waktu (Due Date) wajib diisi.");
      return;
    }
    setAsLoading(true);
    const supabase = createClient();

    const { data, error } = await supabase
      .from("assessments")
      .insert({
        course_id: course.id,
        title: asTitle.trim(),
        description: asDesc.trim() || null,
        type: asType,
        due_date: new Date(asDueDate).toISOString(),
        duration_minutes: asType === "quiz" ? Number(asDuration) || 60 : null,
        is_published: true,
        created_by: profile.id,
      })
      .select()
      .single();

    setAsLoading(false);
    if (error) {
      alert("Gagal membuat asesmen: " + error.message);
      return;
    }

    setAssessments((prev) => [...prev, data as Assessment]);
    setAsTitle("");
    setAsDesc("");
    setAsDueDate("");
    router.refresh();
  }

  async function handleDeleteAssessment(id: string) {
    if (!confirm("Hapus asesmen beserta seluruh soal & histori pengerjaannya?")) return;
    const supabase = createClient();
    const { error } = await supabase.from("assessments").delete().eq("id", id);
    if (error) {
      alert(error.message);
      return;
    }
    setAssessments((prev) => prev.filter((a) => a.id !== id));
  }

  // --- HANDLERS EXCEL MAHASISWA ---
  function handleDownloadTemplate() {
    const sampleData = [
      { Nama: "Ahmad Fauzi", NIM: "202401001" },
      { Nama: "Siti Rahmawati", NIM: "202401002" },
    ];
    const worksheet = XLSX.utils.json_to_sheet(sampleData);
    worksheet["!cols"] = [{ wch: 30 }, { wch: 18 }];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Mahasiswa");
    XLSX.writeFile(workbook, `template_mahasiswa_${course.code}.xlsx`);
  }

  function handleExcelUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportResults(null);
    setImportMessage(null);

    const reader = new FileReader();
    reader.onload = (evt) => {
      const data = evt.target?.result;
      const workbook = XLSX.read(data, { type: "array" });
      const sheetName = workbook.SheetNames[0];
      const sheet = workbook.Sheets[sheetName];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);

      const parsed: ParsedStudent[] = rows
        .map((row) => {
          const keys = Object.keys(row);
          const namaKey = keys.find((k) => k.toLowerCase().includes("nama"));
          const nimKey = keys.find((k) => k.toLowerCase().includes("nim"));
          return {
            nama: namaKey ? String(row[namaKey] ?? "").trim() : "",
            nim: nimKey ? String(row[nimKey] ?? "").trim() : "",
          };
        })
        .filter((r) => r.nama || r.nim);

      setParsedStudents(parsed);
    };
    reader.readAsArrayBuffer(file);
  }

  async function handleConfirmImport() {
    if (parsedStudents.length === 0) return;
    setImportLoading(true);
    setImportMessage(null);

    try {
      const res = await fetch("/api/dosen/import-students", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courseId: course.id,
          students: parsedStudents,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || "Gagal mengimpor mahasiswa.");
      } else {
        setImportResults(data.results || []);
        setImportMessage(data.message);
        setParsedStudents([]);

        // Refresh enrollments list
        const supabase = createClient();
        const { data: updated } = await supabase
          .from("enrollments")
          .select("*, student:profiles!enrollments_student_id_fkey(*)")
          .eq("course_id", course.id)
          .order("enrolled_at", { ascending: false });
        if (updated) setEnrollments(updated as Enrollment[]);
        router.refresh();
      }
    } catch {
      alert("Terjadi kesalahan jaringan saat import.");
    } finally {
      setImportLoading(false);
    }
  }

  async function handleRemoveEnrollment(enrollmentId: string) {
    if (!confirm("Keluarkan mahasiswa ini dari matakuliah?")) return;
    const supabase = createClient();
    const { error } = await supabase.from("enrollments").delete().eq("id", enrollmentId);
    if (error) {
      alert(error.message);
      return;
    }
    setEnrollments((prev) => prev.filter((e) => e.id !== enrollmentId));
  }

  // --- REKAP & EXPORT NILAI KE EXCEL ---
  function getStudentAssessmentScore(studentId: string, assessment: Assessment): number | null {
    if (assessment.type === "quiz") {
      const attempt = courseAttempts.find(
        (a) => a.assessment_id === assessment.id && a.student_id === studentId
      );
      return attempt ? Number(attempt.total_score) : null;
    } else {
      const sub = courseSubmissions.find(
        (s) => s.assessment_id === assessment.id && s.student_id === studentId
      );
      return sub && sub.grade !== null ? Number(sub.grade) : null;
    }
  }

  const sortedEnrollments = [...enrollments].sort((a, b) => {
    const stA = Array.isArray(a.student) ? a.student[0] : a.student;
    const stB = Array.isArray(b.student) ? b.student[0] : b.student;
    return (stA?.nim || "").localeCompare(stB?.nim || "");
  });

  function handleExportGradesExcel() {
    if (sortedEnrollments.length === 0) {
      alert("Belum ada mahasiswa yang terdaftar pada matakuliah ini.");
      return;
    }

    // Format kolom: NO | NIM | Nama | Jenis Asesmen 1 | Jenis Asesmen 2 | ...
    const rows = sortedEnrollments.map((en, idx) => {
      const st = Array.isArray(en.student) ? en.student[0] : en.student;
      const rowObj: Record<string, string | number> = {
        NO: idx + 1,
        NIM: st?.nim || "-",
        Nama: st?.full_name || "-",
      };

      assessments.forEach((asmt, asIdx) => {
        const typeTag = asmt.type === "quiz" ? "Kuis" : "Penugasan";
        const colName = `${asIdx + 1}. ${asmt.title} (${typeTag})`;
        const score = st?.id ? getStudentAssessmentScore(st.id, asmt) : null;
        rowObj[colName] = score !== null ? score : "-";
      });

      return rowObj;
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    ws["!cols"] = [
      { wch: 6 },
      { wch: 16 },
      { wch: 28 },
      ...assessments.map(() => ({ wch: 24 })),
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Rekap_Nilai");
    XLSX.writeFile(wb, `rekap_nilai_${course.code}.xlsx`);
  }

  return (
    <div className="space-y-6">
      {/* Header Matakuliah */}
      <div>
        <Link
          href="/courses"
          className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-indigo-600 mb-3"
        >
          <ArrowLeft className="w-4 h-4" /> Kembali ke Matakuliah
        </Link>
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs">
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <span className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 text-xs font-bold">
              {course.code}
            </span>
            <span className="text-xs text-slate-500">{course.semester}</span>
          </div>
          <h1 className="text-2xl font-bold text-slate-900">{course.name}</h1>
          {course.description && (
            <p className="text-sm text-slate-600 mt-1">{course.description}</p>
          )}
          <p className="text-xs text-slate-500 mt-3">
            Dosen Pengampu: <span className="font-semibold text-slate-700">{dosenObj?.full_name || "-"}</span>
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 border-b border-slate-200 overflow-x-auto">
        <button
          onClick={() => setActiveTab("materials")}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold border-b-2 transition whitespace-nowrap cursor-pointer ${
            activeTab === "materials"
              ? "border-indigo-600 text-indigo-600"
              : "border-transparent text-slate-500 hover:text-slate-800"
          }`}
        >
          <BookOpen className="w-4 h-4" />
          Materi ({materials.length})
        </button>

        <button
          onClick={() => setActiveTab("assessments")}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold border-b-2 transition whitespace-nowrap cursor-pointer ${
            activeTab === "assessments"
              ? "border-indigo-600 text-indigo-600"
              : "border-transparent text-slate-500 hover:text-slate-800"
          }`}
        >
          <ClipboardList className="w-4 h-4" />
          Asesmen &amp; Soal ({assessments.length})
        </button>

        {canManage && (
          <>
            <button
              onClick={() => setActiveTab("students")}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold border-b-2 transition whitespace-nowrap cursor-pointer ${
                activeTab === "students"
                  ? "border-indigo-600 text-indigo-600"
                  : "border-transparent text-slate-500 hover:text-slate-800"
              }`}
            >
              <Users className="w-4 h-4" />
              Mahasiswa &amp; Import Excel ({enrollments.length})
            </button>

            <button
              onClick={() => setActiveTab("grades")}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold border-b-2 transition whitespace-nowrap cursor-pointer ${
                activeTab === "grades"
                  ? "border-indigo-600 text-indigo-600"
                  : "border-transparent text-slate-500 hover:text-slate-800"
              }`}
            >
              <BarChart3 className="w-4 h-4" />
              Rekap &amp; Export Nilai
            </button>
          </>
        )}
      </div>

      {/* TAB 1: MATERI */}
      {activeTab === "materials" && (
        <div className="space-y-6">
          {canManage && (
            <form
              onSubmit={handleAddMaterial}
              className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4"
            >
              <h2 className="font-semibold text-slate-900 flex items-center gap-2">
                <Plus className="w-4 h-4 text-indigo-600" />
                Input Materi Baru
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Judul Materi
                  </label>
                  <input
                    type="text"
                    required
                    value={matTitle}
                    onChange={(e) => setMatTitle(e.target.value)}
                    placeholder="Contoh: Pertemuan 1 - Pengantar Jaringan"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Link Eksternal / Video (Opsional)
                  </label>
                  <input
                    type="url"
                    value={matUrl}
                    onChange={(e) => setMatUrl(e.target.value)}
                    placeholder="https://youtube.com/... atau Google Drive"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Deskripsi Singkat
                  </label>
                  <input
                    type="text"
                    value={matDesc}
                    onChange={(e) => setMatDesc(e.target.value)}
                    placeholder="Ringkasan topik pembelajaran..."
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Konten / Catatan Materi (Opsional)
                  </label>
                  <textarea
                    rows={3}
                    value={matContent}
                    onChange={(e) => setMatContent(e.target.value)}
                    placeholder="Tuliskan ringkasan materi atau instruksi belajar..."
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Lampiran File (PDF, PPTX, DOCX - Opsional)
                  </label>
                  <input
                    type="file"
                    onChange={(e) => setMatFile(e.target.files?.[0] || null)}
                    className="block w-full text-sm text-slate-600 file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100"
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={matLoading}
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  {matLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                  Simpan Materi
                </button>
              </div>
            </form>
          )}

          <div className="space-y-3">
            {materials.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
                Belum ada materi untuk matakuliah ini.
              </div>
            ) : (
              materials.map((m) => (
                <div
                  key={m.id}
                  className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                        <FileText className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="font-bold text-slate-900">{m.title}</h3>
                        {m.description && (
                          <p className="text-sm text-slate-600 mt-0.5">{m.description}</p>
                        )}
                        <p className="text-xs text-slate-400 mt-1">
                          Dipublikasikan{" "}
                          {new Date(m.created_at).toLocaleDateString("id-ID", {
                            day: "numeric",
                            month: "long",
                            year: "numeric",
                          })}
                        </p>
                      </div>
                    </div>
                    {canManage && (
                      <button
                        onClick={() => handleDeleteMaterial(m.id)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                        title="Hapus materi"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {m.content && (
                    <div className="bg-slate-50 rounded-xl p-4 text-sm text-slate-700 whitespace-pre-wrap border border-slate-100">
                      {m.content}
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2">
                    {m.file_url && (
                      <a
                        href={m.file_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Unduh {m.file_name || "Lampiran"}
                      </a>
                    )}
                    {m.external_url && (
                      <a
                        href={m.external_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Buka Tautan Materi
                      </a>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 2: ASESMEN & SOAL */}
      {activeTab === "assessments" && (
        <div className="space-y-6">
          {canManage && (
            <form
              onSubmit={handleAddAssessment}
              className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4"
            >
              <h2 className="font-semibold text-slate-900 flex items-center gap-2">
                <Plus className="w-4 h-4 text-indigo-600" />
                Buat Asesmen Materi Baru
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Judul Asesmen
                  </label>
                  <input
                    type="text"
                    required
                    value={asTitle}
                    onChange={(e) => setAsTitle(e.target.value)}
                    placeholder="Contoh: Kuis Bab 1 / Tugas Makalah"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tipe Asesmen
                  </label>
                  <select
                    value={asType}
                    onChange={(e) => setAsType(e.target.value as AssessmentType)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                  >
                    <option value="quiz">Kuis / Ujian (Soal PG &amp; Essay)</option>
                    <option value="assignment">Penugasan (Upload File Mahasiswa)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Batas Waktu (Due Date)
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={asDueDate}
                    onChange={(e) => setAsDueDate(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                {asType === "quiz" && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Durasi Pengerjaan (Menit)
                    </label>
                    <input
                      type="number"
                      min={5}
                      max={300}
                      value={asDuration}
                      onChange={(e) => setAsDuration(e.target.value)}
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                )}
                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Instruksi / Deskripsi
                  </label>
                  <textarea
                    rows={2}
                    value={asDesc}
                    onChange={(e) => setAsDesc(e.target.value)}
                    placeholder="Tuliskan petunjuk pengerjaan untuk mahasiswa..."
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={asLoading}
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  {asLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                  Buat Asesmen
                </button>
              </div>
            </form>
          )}

          <div className="space-y-3">
            {assessments.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
                Belum ada asesmen pada matakuliah ini.
              </div>
            ) : (
              assessments.map((a) => {
                const isPastDue = new Date(a.due_date) < new Date();
                const attempt = myAttempts.find((at) => at.assessment_id === a.id);
                const submission = mySubmissions.find((s) => s.assessment_id === a.id);

                return (
                  <div
                    key={a.id}
                    className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                            a.type === "quiz"
                              ? "bg-indigo-50 text-indigo-700"
                              : "bg-emerald-50 text-emerald-700"
                          }`}
                        >
                          {a.type === "quiz" ? "Kuis / Soal" : "Penugasan Upload"}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-medium ${
                            isPastDue ? "text-red-600" : "text-slate-500"
                          }`}
                        >
                          <Clock className="w-3.5 h-3.5" />
                          Due:{" "}
                          {new Date(a.due_date).toLocaleString("id-ID", {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                          {isPastDue && " (Berakhir)"}
                        </span>
                        {a.type === "quiz" && a.duration_minutes && (
                          <span className="text-xs text-slate-500">
                            · {a.duration_minutes} menit
                          </span>
                        )}
                      </div>
                      <h3 className="font-bold text-slate-900 text-base">{a.title}</h3>
                      {a.description && (
                        <p className="text-sm text-slate-600">{a.description}</p>
                      )}
                    </div>

                    {/* Aksi Dosen / Super Admin */}
                    {canManage ? (
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {a.type === "quiz" ? (
                          <>
                            <Link
                              href={`/courses/${course.id}/assessments/${a.id}/questions`}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold"
                            >
                              <ListChecks className="w-3.5 h-3.5" />
                              Kelola Soal
                            </Link>
                            <Link
                              href={`/courses/${course.id}/assessments/${a.id}/take?preview=true`}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-semibold"
                            >
                              <Play className="w-3.5 h-3.5" />
                              Testing Soal
                            </Link>
                            <Link
                              href={`/courses/${course.id}/assessments/${a.id}/results`}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold"
                            >
                              <History className="w-3.5 h-3.5" />
                              Histori &amp; Nilai
                            </Link>
                          </>
                        ) : (
                          <Link
                            href={`/courses/${course.id}/assessments/${a.id}/results`}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-semibold"
                          >
                            <History className="w-3.5 h-3.5" />
                            Lihat Pengumpulan
                          </Link>
                        )}
                        <button
                          onClick={() => handleDeleteAssessment(a.id)}
                          className="p-2 rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                          title="Hapus asesmen"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      /* Aksi Mahasiswa */
                      <div className="flex items-center gap-2 shrink-0">
                        {a.type === "quiz" ? (
                          attempt?.status === "submitted" ? (
                            <div className="text-right">
                              <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-700 text-xs font-semibold">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Selesai · Skor: {attempt.total_score}/{attempt.max_score}
                              </span>
                            </div>
                          ) : isPastDue ? (
                            <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 text-slate-500 text-xs font-semibold">
                              <Lock className="w-3.5 h-3.5" />
                              Melewati Due Date
                            </span>
                          ) : (
                            <Link
                              href={`/courses/${course.id}/assessments/${a.id}/take`}
                              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
                            >
                              <Play className="w-3.5 h-3.5" />
                              Kerjakan Soal
                            </Link>
                          )
                        ) : (
                          <Link
                            href={`/courses/${course.id}/assessments/${a.id}/submit`}
                            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold ${
                              submission
                                ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                : isPastDue
                                ? "bg-slate-100 text-slate-500"
                                : "bg-indigo-600 hover:bg-indigo-700 text-white"
                            }`}
                          >
                            <Upload className="w-3.5 h-3.5" />
                            {submission
                              ? submission.grade !== null
                                ? `Terkumpul · Nilai: ${submission.grade}`
                                : "Sudah Dikumpulkan"
                              : isPastDue
                              ? "Tenggat Berakhir"
                              : "Upload Penugasan"}
                          </Link>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TAB 3: MAHASISWA & IMPORT EXCEL */}
      {activeTab === "students" && canManage && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-semibold text-slate-900 flex items-center gap-2">
                  <FileSpreadsheet className="w-5 h-5 text-emerald-600" />
                  Import Data Mahasiswa dari Excel
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Upload file Excel (.xlsx) berisi kolom <strong>Nama</strong> dan{" "}
                  <strong>NIM</strong>. Akun mahasiswa akan dibuat otomatis (password default:{" "}
                  <code className="bg-slate-100 px-1 rounded">Mhs&lt;NIM&gt;</code>) dan
                  didaftarkan ke matakuliah ini.
                </p>
              </div>
              <button
                onClick={handleDownloadTemplate}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-semibold shrink-0 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                Download Template Excel
              </button>
            </div>

            <div className="border-2 border-dashed border-slate-300 rounded-2xl p-6 text-center">
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleExcelUpload}
                className="block mx-auto text-sm text-slate-600 file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-indigo-600 file:text-white hover:file:bg-indigo-700 cursor-pointer"
              />
            </div>

            {parsedStudents.length > 0 && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-semibold text-slate-800">
                    Preview Data ({parsedStudents.length} mahasiswa terdeteksi)
                  </p>
                  <button
                    onClick={handleConfirmImport}
                    disabled={importLoading}
                    className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                  >
                    {importLoading ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Upload className="w-4 h-4" />
                    )}
                    Import &amp; Daftarkan Sekarang
                  </button>
                </div>
                <div className="max-h-56 overflow-y-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 text-slate-500 sticky top-0">
                      <tr>
                        <th className="px-4 py-2">#</th>
                        <th className="px-4 py-2">Nama</th>
                        <th className="px-4 py-2">NIM</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {parsedStudents.map((s, idx) => (
                        <tr key={idx}>
                          <td className="px-4 py-2 text-slate-400">{idx + 1}</td>
                          <td className="px-4 py-2 font-medium text-slate-800">{s.nama}</td>
                          <td className="px-4 py-2 font-mono">{s.nim}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {importMessage && (
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2">
                <p className="text-sm font-semibold text-emerald-800 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4" /> {importMessage}
                </p>
                {importResults && importResults.length > 0 && (
                  <div className="max-h-48 overflow-y-auto bg-white rounded-lg border border-emerald-100">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-50 text-slate-500">
                        <tr>
                          <th className="px-3 py-1.5">NIM</th>
                          <th className="px-3 py-1.5">Nama</th>
                          <th className="px-3 py-1.5">Password Default</th>
                          <th className="px-3 py-1.5">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {importResults.map((r, i) => (
                          <tr key={i}>
                            <td className="px-3 py-1.5 font-mono">{r.nim}</td>
                            <td className="px-3 py-1.5">{r.nama}</td>
                            <td className="px-3 py-1.5 font-mono">
                              {r.status === "created_and_enrolled"
                                ? r.defaultPassword
                                : "(akun lama)"}
                            </td>
                            <td className="px-3 py-1.5">
                              {r.status === "failed" ? (
                                <span className="text-red-600 inline-flex items-center gap-1">
                                  <AlertCircle className="w-3 h-3" /> {r.error}
                                </span>
                              ) : (
                                <span className="text-emerald-700 font-medium">
                                  {r.status === "created_and_enrolled"
                                    ? "Akun dibuat & terdaftar"
                                    : "Terdaftar (akun sudah ada)"}
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Daftar Mahasiswa Terdaftar */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h3 className="font-semibold text-slate-900">
                Daftar Mahasiswa Terdaftar ({enrollments.length})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-5 py-3">NIM</th>
                    <th className="px-5 py-3">Nama Lengkap</th>
                    <th className="px-5 py-3">Email Login</th>
                    <th className="px-5 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {enrollments.map((en) => {
                    const st = Array.isArray(en.student) ? en.student[0] : en.student;
                    return (
                      <tr key={en.id} className="hover:bg-slate-50">
                        <td className="px-5 py-3 font-mono text-xs font-semibold text-slate-700">
                          {st?.nim || "-"}
                        </td>
                        <td className="px-5 py-3 font-medium text-slate-900">
                          {st?.full_name || "-"}
                        </td>
                        <td className="px-5 py-3 text-slate-600 text-xs">
                          {st?.email || "-"}
                        </td>
                        <td className="px-5 py-3 text-right">
                          <button
                            onClick={() => handleRemoveEnrollment(en.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                            title="Keluarkan dari matakuliah"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {enrollments.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-5 py-8 text-center text-slate-500">
                        Belum ada mahasiswa yang terdaftar. Silakan import dari Excel di atas.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: REKAP & EXPORT NILAI KE EXCEL */}
      {activeTab === "grades" && canManage && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold text-slate-900 flex items-center gap-2">
                <FileSpreadsheet className="w-5 h-5 text-emerald-600" />
                Rekap Nilai Mahasiswa — {course.code}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Format Export Excel:{" "}
                <code className="bg-slate-100 px-1.5 py-0.5 rounded text-slate-700">
                  NO | NIM | Nama | Asesmen 1 | Asesmen 2 | Asesmen 3 ...
                </code>
              </p>
            </div>
            <button
              type="button"
              onClick={handleExportGradesExcel}
              disabled={sortedEnrollments.length === 0}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold shrink-0 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Export Nilai ke Excel (.xlsx)
            </button>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3 whitespace-nowrap">NO</th>
                    <th className="px-4 py-3 whitespace-nowrap">NIM</th>
                    <th className="px-4 py-3 whitespace-nowrap">Nama</th>
                    {assessments.map((asmt, idx) => (
                      <th key={asmt.id} className="px-4 py-3 whitespace-nowrap">
                        <div>
                          {idx + 1}. {asmt.title}
                        </div>
                        <div className="text-[10px] font-normal text-slate-400">
                          {asmt.type === "quiz" ? "Kuis / Soal" : "Penugasan"}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sortedEnrollments.map((en, idx) => {
                    const st = Array.isArray(en.student) ? en.student[0] : en.student;
                    return (
                      <tr key={en.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3 text-slate-500 font-mono text-xs">
                          {idx + 1}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-700 whitespace-nowrap">
                          {st?.nim || "-"}
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-900 whitespace-nowrap">
                          {st?.full_name || "-"}
                        </td>
                        {assessments.map((asmt) => {
                          const score = st?.id
                            ? getStudentAssessmentScore(st.id, asmt)
                            : null;
                          return (
                            <td
                              key={asmt.id}
                              className="px-4 py-3 font-mono text-xs whitespace-nowrap"
                            >
                              {score !== null ? (
                                <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 font-semibold">
                                  {score}
                                </span>
                              ) : (
                                <span className="text-slate-400">-</span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                  {sortedEnrollments.length === 0 && (
                    <tr>
                      <td
                        colSpan={3 + assessments.length}
                        className="px-5 py-8 text-center text-slate-500"
                      >
                        Belum ada mahasiswa yang terdaftar pada matakuliah ini.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
