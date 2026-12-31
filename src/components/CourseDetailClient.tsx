"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import type {
  Assessment,
  AssessmentType,
  AssignmentSubmission,
  Course,
  Enrollment,
  Material,
  NetworkLabSubmission,
  Profile,
  QuizAttempt,
  QuizExtraAttempt,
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
  UserCheck,
  Search,
  UserPlus,
  Network,
  Pencil,
  Save,
  X,
  Camera,
  CameraOff,
  ShieldCheck,
  ShieldOff,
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
  myLabSubmissions: NetworkLabSubmission[];
  myExtraAttempts: QuizExtraAttempt[];
  courseAttempts: QuizAttempt[];
  courseSubmissions: AssignmentSubmission[];
  courseLabSubmissions: NetworkLabSubmission[];
  allStudents: Profile[];
  managedCourses: Pick<Course, "id" | "code" | "name" | "kelas" | "semester">[];
}

interface ParsedStudent {
  nama: string;
  nim: string;
  prodi?: string;
  kelas?: string;
}

interface ImportResult {
  nim: string;
  nama: string;
  prodi?: string;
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
  myLabSubmissions,
  myExtraAttempts,
  courseAttempts,
  courseSubmissions,
  courseLabSubmissions,
  allStudents,
  managedCourses,
}: Props) {
  const router = useRouter();
  const hasNetworkSim =
    !!course.enable_network_sim || course.name.toLowerCase().includes("jaringan");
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
  const [asLabUnlimitedTime, setAsLabUnlimitedTime] = useState(false);
  const [asMcSeconds, setAsMcSeconds] = useState("60");
  const [asEssaySeconds, setAsEssaySeconds] = useState("180");
  const [asMaxAttempts, setAsMaxAttempts] = useState("1");
  const [asPublishNow, setAsPublishNow] = useState(false);
  const [asShuffleQuestions, setAsShuffleQuestions] = useState(true);
  const [asRequireCamera, setAsRequireCamera] = useState(true);
  const [asRequireRemoteCheck, setAsRequireRemoteCheck] = useState(true);
  const [asSubmissionMode, setAsSubmissionMode] = useState<"individual" | "group">("individual");
  const [asReferenceAssessmentId, setAsReferenceAssessmentId] = useState<string>("");
  const [asGradingRubric, setAsGradingRubric] = useState<string>("");
  const [asMaxFileMb, setAsMaxFileMb] = useState<string>("15");
  const [asLabInstructions, setAsLabInstructions] = useState("");
  const [asLoading, setAsLoading] = useState(false);
  const [togglingPublishId, setTogglingPublishId] = useState<string | null>(null);
  const [togglingCameraId, setTogglingCameraId] = useState<string | null>(null);
  const [togglingRemoteId, setTogglingRemoteId] = useState<string | null>(null);

  // Modal Edit Waktu Pengerjaan (Quiz & Praktikum)
  const [editingTimeAsmt, setEditingTimeAsmt] = useState<Assessment | null>(null);
  const [editTimeDueDate, setEditTimeDueDate] = useState("");
  const [editTimeDuration, setEditTimeDuration] = useState("60");
  const [editTimeUnlimited, setEditTimeUnlimited] = useState(false);
  const [editTimeShuffle, setEditTimeShuffle] = useState(true);
  const [editTimeRequireCamera, setEditTimeRequireCamera] = useState(true);
  const [editTimeRequireRemote, setEditTimeRequireRemote] = useState(true);
  const [editRefAssessmentId, setEditRefAssessmentId] = useState<string>("");
  const [editGradingRubric, setEditGradingRubric] = useState<string>("");
  const [editMaxFileMb, setEditMaxFileMb] = useState<string>("15");
  const [editTimeMcSecs, setEditTimeMcSecs] = useState("60");
  const [editTimeEssaySecs, setEditTimeEssaySecs] = useState("180");
  const [savingTime, setSavingTime] = useState(false);

  // State Mahasiswa & Excel Import
  const [enrollments, setEnrollments] = useState<Enrollment[]>(initialEnrollments);
  const [parsedStudents, setParsedStudents] = useState<ParsedStudent[]>([]);
  const [importLoading, setImportLoading] = useState(false);
  const [importResults, setImportResults] = useState<ImportResult[] | null>(null);
  const [importMessage, setImportMessage] = useState<string | null>(null);

  // State Tambah Mahasiswa Manual (Tanpa Excel)
  const [manualName, setManualName] = useState("");
  const [manualNim, setManualNim] = useState("");
  const [manualProdi, setManualProdi] = useState("Sistem Informasi");
  const [manualKelas, setManualKelas] = useState(course.kelas || "Kelas A");
  const [manualLoading, setManualLoading] = useState(false);
  const [manualMsg, setManualMsg] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // State Tambah Mahasiswa dari Database ke 1 / Beberapa Matkul
  const [dbStudentSearch, setDbStudentSearch] = useState("");
  const [dbProdiFilter, setDbProdiFilter] = useState("all");
  const [dbKelasFilter, setDbKelasFilter] = useState("all");
  const [selectedDbStudents, setSelectedDbStudents] = useState<string[]>([]);
  const [selectedTargetCourses, setSelectedTargetCourses] = useState<string[]>([course.id]);
  const [dbEnrollLoading, setDbEnrollLoading] = useState(false);
  const [dbEnrollMsg, setDbEnrollMsg] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const dosenNames: string[] = [];
  if (Array.isArray(course.course_dosens) && course.course_dosens.length > 0) {
    course.course_dosens.forEach((cd) => {
      const d = Array.isArray(cd.dosen) ? cd.dosen[0] : cd.dosen;
      if (d?.full_name) dosenNames.push(d.full_name);
    });
  }
  if (dosenNames.length === 0) {
    const dosenObj = Array.isArray(course.dosen) ? course.dosen[0] : course.dosen;
    if (dosenObj?.full_name) dosenNames.push(dosenObj.full_name);
  }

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
        duration_minutes:
          asType === "quiz"
            ? Math.max(5, Number(asDuration) || 60)
            : asType === "network_lab" || asType === "diagram_lab"
            ? asLabUnlimitedTime
              ? null
              : Math.max(5, Number(asDuration) || 60)
            : null,
        mc_seconds: asType === "quiz" ? Math.max(10, Number(asMcSeconds) || 60) : null,
        essay_seconds:
          asType === "quiz" ? Math.max(15, Number(asEssaySeconds) || 180) : null,
        max_attempts: asType === "quiz" ? Math.max(1, Number(asMaxAttempts) || 1) : 1,
        is_published: asType === "assignment" ? true : asPublishNow,
        shuffle_questions: asType === "quiz" ? asShuffleQuestions : true,
        require_camera: asType !== "assignment" ? asRequireCamera : false,
        require_remote_check: asType !== "assignment" ? asRequireRemoteCheck : false,
        submission_mode: asType === "assignment" ? asSubmissionMode : "individual",
        reference_assessment_id:
          asType === "quiz" && asReferenceAssessmentId ? asReferenceAssessmentId : null,
        grading_rubric: asType === "assignment" ? asGradingRubric.trim() || null : null,
        max_file_size_mb:
          asType === "assignment"
            ? Math.min(15, Math.max(0.5, Number(asMaxFileMb) || 15))
            : 15,
        lab_instructions:
          asType === "network_lab" || asType === "diagram_lab"
            ? asLabInstructions.trim() || null
            : null,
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
    setAsPublishNow(false);
    setAsLabUnlimitedTime(false);
    setAsLabInstructions("");
    setAsSubmissionMode("individual");
    setAsReferenceAssessmentId("");
    setAsGradingRubric("");
    setAsMaxFileMb("15");
    router.refresh();
  }

  async function handleTogglePublish(a: Assessment, nextPublished: boolean) {
    const confirmText = nextPublished
      ? `Mulai ujian "${a.title}" sekarang? Soal akan langsung tampil dan dapat dikerjakan oleh mahasiswa.`
      : `Sembunyikan "${a.title}" (jadikan Draft)? Soal tidak akan tampil di halaman mahasiswa.`;
    if (!confirm(confirmText)) return;

    setTogglingPublishId(a.id);
    const supabase = createClient();
    const { error } = await supabase
      .from("assessments")
      .update({ is_published: nextPublished })
      .eq("id", a.id);
    setTogglingPublishId(null);

    if (error) {
      alert("Gagal mengubah status ujian: " + error.message);
      return;
    }

    setAssessments((prev) =>
      prev.map((item) =>
        item.id === a.id ? { ...item, is_published: nextPublished } : item
      )
    );
    router.refresh();
  }

  async function handleToggleCamera(a: Assessment) {
    const nextCamera = a.require_camera === false ? true : false;
    setTogglingCameraId(a.id);
    const supabase = createClient();
    const { error } = await supabase
      .from("assessments")
      .update({ require_camera: nextCamera })
      .eq("id", a.id);
    setTogglingCameraId(null);

    if (error) {
      alert("Gagal mengubah pengaturan kamera: " + error.message);
      return;
    }

    setAssessments((prev) =>
      prev.map((item) =>
        item.id === a.id ? { ...item, require_camera: nextCamera } : item
      )
    );
    router.refresh();
  }

  async function handleToggleRemoteCheck(a: Assessment) {
    const nextRemote = a.require_remote_check === false ? true : false;
    setTogglingRemoteId(a.id);
    const supabase = createClient();
    const { error } = await supabase
      .from("assessments")
      .update({ require_remote_check: nextRemote })
      .eq("id", a.id);
    setTogglingRemoteId(null);

    if (error) {
      alert("Gagal mengubah pengaturan Geser CDP: " + error.message);
      return;
    }

    setAssessments((prev) =>
      prev.map((item) =>
        item.id === a.id ? { ...item, require_remote_check: nextRemote } : item
      )
    );
    router.refresh();
  }

  function openEditTimeModal(a: Assessment) {
    setEditingTimeAsmt(a);
    // Konversi ISO ke format datetime-local (YYYY-MM-DDTHH:mm)
    const d = new Date(a.due_date);
    const pad = (n: number) => String(n).padStart(2, "0");
    const localStr = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
      d.getHours()
    )}:${pad(d.getMinutes())}`;
    setEditTimeDueDate(localStr);
    const isUnlimited =
      (a.type === "network_lab" || a.type === "diagram_lab") &&
      (!a.duration_minutes || a.duration_minutes <= 0);
    setEditTimeUnlimited(isUnlimited);
    setEditTimeShuffle(a.shuffle_questions !== false);
    setEditTimeRequireCamera(a.require_camera !== false);
    setEditTimeRequireRemote(a.require_remote_check !== false);
    setEditRefAssessmentId(a.reference_assessment_id || "");
    setEditGradingRubric(a.grading_rubric || "");
    setEditMaxFileMb(String(a.max_file_size_mb ?? 15));
    setEditTimeDuration(String(a.duration_minutes || 60));
    setEditTimeMcSecs(String(a.mc_seconds ?? 60));
    setEditTimeEssaySecs(String(a.essay_seconds ?? 180));
  }

  async function handleSaveEditTime(e: React.FormEvent) {
    e.preventDefault();
    if (!editingTimeAsmt) return;
    setSavingTime(true);
    const supabase = createClient();

    const updatePayload: Record<string, unknown> = {
      due_date: new Date(editTimeDueDate).toISOString(),
    };
    if (editingTimeAsmt.type === "assignment") {
      updatePayload.grading_rubric = editGradingRubric.trim() || null;
      updatePayload.max_file_size_mb = Math.min(15, Math.max(0.5, Number(editMaxFileMb) || 15));
    } else {
      updatePayload.duration_minutes =
        (editingTimeAsmt.type === "network_lab" || editingTimeAsmt.type === "diagram_lab") &&
        editTimeUnlimited
          ? null
          : Math.max(5, Number(editTimeDuration) || 60);
      updatePayload.require_camera = editTimeRequireCamera;
      updatePayload.require_remote_check = editTimeRequireRemote;
    }
    if (editingTimeAsmt.type === "quiz") {
      updatePayload.mc_seconds = Math.max(10, Number(editTimeMcSecs) || 60);
      updatePayload.essay_seconds = Math.max(15, Number(editTimeEssaySecs) || 180);
      updatePayload.shuffle_questions = editTimeShuffle;
      updatePayload.reference_assessment_id = editRefAssessmentId || null;
    }

    const { data, error } = await supabase
      .from("assessments")
      .update(updatePayload)
      .eq("id", editingTimeAsmt.id)
      .select()
      .single();

    setSavingTime(false);
    if (error) {
      alert("Gagal memperbarui waktu pengerjaan: " + error.message);
      return;
    }

    setAssessments((prev) =>
      prev.map((item) =>
        item.id === editingTimeAsmt.id ? (data as Assessment) : item
      )
    );
    setEditingTimeAsmt(null);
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
  async function handleDownloadTemplate() {
    const XLSX = await import("xlsx");
    const sampleData = [
      { Nama: "Ahmad Fauzi", NIM: "202401001", Prodi: "Sistem Informasi", Kelas: "Kelas A" },
      { Nama: "Siti Rahmawati", NIM: "202401002", Prodi: "Sistem Informasi", Kelas: "Kelas B" },
    ];
    const worksheet = XLSX.utils.json_to_sheet(sampleData);
    worksheet["!cols"] = [{ wch: 30 }, { wch: 18 }, { wch: 22 }, { wch: 14 }];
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
    reader.onload = async (evt) => {
      const XLSX = await import("xlsx");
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
          const prodiKey = keys.find((k) => k.toLowerCase().includes("prodi"));
          const kelasKey = keys.find((k) => k.toLowerCase().includes("kelas"));
          return {
            nama: namaKey ? String(row[namaKey] ?? "").trim() : "",
            nim: nimKey ? String(row[nimKey] ?? "").trim() : "",
            prodi: prodiKey ? String(row[prodiKey] ?? "").trim() : "",
            kelas: kelasKey ? String(row[kelasKey] ?? "").trim() : "",
          };
        })
        .filter((r) => r.nama || r.nim);

      setParsedStudents(parsed);
    };
    reader.readAsArrayBuffer(file);
  }

  async function handleManualAddStudent(e: React.FormEvent) {
    e.preventDefault();
    setManualLoading(true);
    setManualMsg(null);

    try {
      const res = await fetch("/api/dosen/import-students", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courseId: course.id,
          students: [
            {
              nama: manualName.trim(),
              nim: manualNim.trim(),
              prodi: manualProdi.trim() || "Sistem Informasi",
              kelas: manualKelas.trim() || "Kelas A",
            },
          ],
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setManualMsg({ type: "error", text: data.error || "Gagal menambahkan mahasiswa." });
      } else {
        const first = data.results?.[0];
        if (first?.status === "failed") {
          setManualMsg({ type: "error", text: first.error || "Gagal menambahkan." });
        } else {
          setManualMsg({
            type: "success",
            text:
              first?.status === "enrolled_existing"
                ? `Mahasiswa "${first.nama}" (NIM ${first.nim}) sudah ada di database dan otomatis didaftarkan ke matakuliah ini.`
                : `Akun mahasiswa "${first?.nama}" berhasil dibuat (Password default: ${first?.defaultPassword}) dan didaftarkan ke matakuliah ini!`,
          });
          setManualName("");
          setManualNim("");

          const supabase = createClient();
          const { data: updated } = await supabase
            .from("enrollments")
            .select("*, student:profiles!enrollments_student_id_fkey(*)")
            .eq("course_id", course.id)
            .order("enrolled_at", { ascending: false });
          if (updated) setEnrollments(updated as Enrollment[]);
          router.refresh();
        }
      }
    } catch {
      setManualMsg({ type: "error", text: "Terjadi kesalahan jaringan." });
    } finally {
      setManualLoading(false);
    }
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

  // --- HANDLERS TAMBAH MAHASISWA EXISTING DARI DATABASE ---
  const enrolledStudentIds = new Set(enrollments.map((e) => e.student_id));
  const uniqueDbProdi = Array.from(
    new Set(
      allStudents
        .map((s) => s.prodi)
        .filter((p): p is string => !!p && p.trim().length > 0)
    )
  ).sort();

  const uniqueDbKelas = Array.from(
    new Set(
      allStudents
        .map((s) => s.kelas)
        .filter((k): k is string => !!k && k.trim().length > 0)
    )
  ).sort();

  const filteredDbStudents = allStudents.filter((s) => {
    const matchProdi = dbProdiFilter === "all" || (s.prodi || "") === dbProdiFilter;
    const matchKelas = dbKelasFilter === "all" || (s.kelas || "") === dbKelasFilter;
    const q = dbStudentSearch.trim().toLowerCase();
    const matchQuery =
      !q ||
      s.full_name.toLowerCase().includes(q) ||
      (s.nim && s.nim.toLowerCase().includes(q)) ||
      s.email.toLowerCase().includes(q);
    return matchProdi && matchKelas && matchQuery;
  });

  function toggleDbStudent(id: string) {
    setSelectedDbStudents((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function toggleTargetCourse(id: string) {
    setSelectedTargetCourses((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function toggleAllFilteredDbStudents() {
    const ids = filteredDbStudents.map((s) => s.id);
    const allSelected = ids.length > 0 && ids.every((id) => selectedDbStudents.includes(id));
    if (allSelected) {
      setSelectedDbStudents((prev) => prev.filter((id) => !ids.includes(id)));
    } else {
      setSelectedDbStudents((prev) => Array.from(new Set([...prev, ...ids])));
    }
  }

  async function handleEnrollExistingStudents() {
    if (selectedDbStudents.length === 0 || selectedTargetCourses.length === 0) {
      setDbEnrollMsg({
        type: "error",
        text: "Pilih minimal 1 mahasiswa dan 1 matakuliah tujuan.",
      });
      return;
    }

    setDbEnrollLoading(true);
    setDbEnrollMsg(null);
    const supabase = createClient();

    const rows: { course_id: string; student_id: string }[] = [];
    for (const course_id of selectedTargetCourses) {
      for (const student_id of selectedDbStudents) {
        rows.push({ course_id, student_id });
      }
    }

    const { error } = await supabase
      .from("enrollments")
      .upsert(rows, { onConflict: "course_id,student_id" });

    if (error) {
      setDbEnrollLoading(false);
      setDbEnrollMsg({ type: "error", text: "Gagal mendaftarkan: " + error.message });
      return;
    }

    // Refresh daftar mahasiswa pada matakuliah aktif jika matkul ini termasuk tujuan
    if (selectedTargetCourses.includes(course.id)) {
      const { data: updated } = await supabase
        .from("enrollments")
        .select("*, student:profiles!enrollments_student_id_fkey(*)")
        .eq("course_id", course.id)
        .order("enrolled_at", { ascending: false });
      if (updated) setEnrollments(updated as Enrollment[]);
    }

    setDbEnrollLoading(false);
    setDbEnrollMsg({
      type: "success",
      text: `Berhasil mendaftarkan ${selectedDbStudents.length} mahasiswa ke ${selectedTargetCourses.length} matakuliah!`,
    });
    setSelectedDbStudents([]);
    router.refresh();
  }

  // --- REKAP & EXPORT NILAI KE EXCEL ---
  function getStudentAssessmentScore(studentId: string, assessment: Assessment): number | null {
    if (assessment.type === "quiz") {
      const attempt = courseAttempts.find(
        (a) => a.assessment_id === assessment.id && a.student_id === studentId
      );
      return attempt ? Number(attempt.total_score) : null;
    } else if (assessment.type === "network_lab") {
      const lab = courseLabSubmissions.find(
        (l) => l.assessment_id === assessment.id && l.student_id === studentId
      );
      return lab && lab.grade !== null ? Number(lab.grade) : null;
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

  async function handleExportGradesExcel() {
    if (sortedEnrollments.length === 0) {
      alert("Belum ada mahasiswa yang terdaftar pada matakuliah ini.");
      return;
    }
    const XLSX = await import("xlsx");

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
            <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 text-xs font-semibold">
              {course.kelas || "Kelas A"}
            </span>
            <span className="text-xs text-slate-500">{course.semester}</span>
          </div>
          <h1 className="text-2xl font-bold text-slate-900">{course.name}</h1>
          {course.description && (
            <p className="text-sm text-slate-600 mt-1">{course.description}</p>
          )}
          <p className="text-xs text-slate-500 mt-3">
            Dosen Pengampu:{" "}
            <span className="font-semibold text-slate-700">
              {dosenNames.length > 0 ? dosenNames.join(", ") : "-"}
            </span>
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
                    <option value="quiz">Kuis / Ujian (PG, Essay, Simulasi Cisco/Draw.io)</option>
                    <option value="assignment">Penugasan (Upload File Mahasiswa)</option>
                    <option value="diagram_lab">
                      Praktikum Diagram (Draw.io: Flowchart, Activity, Use Case, ERD)
                    </option>
                    {hasNetworkSim && (
                      <option value="network_lab">
                        Praktikum Jaringan (Simulasi Packet Tracer)
                      </option>
                    )}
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
                  <>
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
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Maksimal Kesempatan Mengerjakan
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={10}
                        value={asMaxAttempts}
                        onChange={(e) => setAsMaxAttempts(e.target.value)}
                        className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Waktu per Soal Pilihan Ganda (Detik)
                      </label>
                      <input
                        type="number"
                        min={10}
                        max={600}
                        value={asMcSeconds}
                        onChange={(e) => setAsMcSeconds(e.target.value)}
                        className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Waktu per Soal Essay / Uraian (Detik)
                      </label>
                      <input
                        type="number"
                        min={15}
                        max={1800}
                        value={asEssaySeconds}
                        onChange={(e) => setAsEssaySeconds(e.target.value)}
                        className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Status Publikasi Ujian
                      </label>
                      <select
                        value={asPublishNow ? "published" : "draft"}
                        onChange={(e) => setAsPublishNow(e.target.value === "published")}
                        className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                      >
                        <option value="draft">
                          Simpan Draft (Belum Dimulai — Soal TIDAK tampil di mahasiswa)
                        </option>
                        <option value="published">
                          Langsung Mulai (Tampil di mahasiswa sekarang)
                        </option>
                      </select>
                    </div>
                    <div className="md:col-span-2 flex flex-wrap gap-4 pt-1">
                      <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={asShuffleQuestions}
                          onChange={(e) => setAsShuffleQuestions(e.target.checked)}
                          className="accent-indigo-600 rounded"
                        />
                        Acak urutan soal untuk setiap mahasiswa
                      </label>
                      <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={asRequireCamera}
                          onChange={(e) => setAsRequireCamera(e.target.checked)}
                          className="accent-indigo-600 rounded"
                        />
                        Wajib ON Kamera &amp; Deteksi AI (Menunduk / Memotret Layar)
                      </label>
                      <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={asRequireRemoteCheck}
                          onChange={(e) => setAsRequireRemoteCheck(e.target.checked)}
                          className="accent-indigo-600 rounded"
                        />
                        Wajib Cek Remote/CDP &amp; Tombol Geser Manusia
                      </label>
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Acuan Laporan Proyek / Penugasan Kelompok untuk Koreksi Essay Gemini AI (Opsional)
                      </label>
                      <select
                        value={asReferenceAssessmentId}
                        onChange={(e) => setAsReferenceAssessmentId(e.target.value)}
                        className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                      >
                        <option value="">
                          -- Tanpa Acuan Laporan (Koreksi berdasarkan kunci jawaban dosen saja) --
                        </option>
                        {assessments
                          .filter((a) => a.type === "assignment")
                          .map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.title} ({a.submission_mode === "group" ? "Kelompok" : "Individu"})
                            </option>
                          ))}
                      </select>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Jika dipilih, Gemini AI akan membandingkan jawaban essay mahasiswa dengan
                        isi laporan proyek / tugas kelompok yang sudah mereka kumpulkan.
                      </p>
                    </div>
                  </>
                )}
                {asType === "assignment" && (
                  <>
                    <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Mode Pengumpulan Penugasan (Upload Google Drive)
                        </label>
                        <select
                          value={asSubmissionMode}
                          onChange={(e) =>
                            setAsSubmissionMode(e.target.value as "individual" | "group")
                          }
                          className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                        >
                          <option value="individual">
                            Individu — Setiap mahasiswa mengumpulkan file masing-masing
                          </option>
                          <option value="group">
                            Kelompok — Semua anggota bisa upload; jika salah satu sudah upload, anggota lain tidak perlu upload lagi
                          </option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Maks. Ukuran File (MB)
                        </label>
                        <input
                          type="number"
                          min={0.5}
                          max={15}
                          step={0.5}
                          value={asMaxFileMb}
                          onChange={(e) => setAsMaxFileMb(e.target.value)}
                          className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                        />
                        <p className="text-[10px] text-slate-400 mt-0.5">
                          0.5 – 15 MB (upload langsung ke Drive)
                        </p>
                      </div>
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Rubrik Penilaian (Opsional — menjadi acuan Mahasiswa, Dosen &amp; Gemini AI)
                      </label>
                      <textarea
                        rows={4}
                        value={asGradingRubric}
                        onChange={(e) => setAsGradingRubric(e.target.value)}
                        placeholder={
                          "Contoh:\n1. Kelengkapan isi & kesesuaian topik (40%)\n2. Analisis, pembahasan & ketepatan hasil (35%)\n3. Kerapian format, struktur & referensi (25%)"
                        }
                        className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                      />
                    </div>
                  </>
                )}
                {(asType === "network_lab" || asType === "diagram_lab") && (
                  <>
                    <div className="space-y-2">
                      <label className="block text-xs font-medium text-slate-700">
                        Waktu Pengerjaan Praktikum (Menit)
                      </label>
                      <input
                        type="number"
                        min={5}
                        max={300}
                        disabled={asLabUnlimitedTime}
                        value={asDuration}
                        onChange={(e) => setAsDuration(e.target.value)}
                        className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm disabled:bg-slate-100 disabled:text-slate-400"
                      />
                      <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={asLabUnlimitedTime}
                          onChange={(e) => setAsLabUnlimitedTime(e.target.checked)}
                          className="accent-indigo-600 rounded"
                        />
                        Nonaktifkan waktu pengerjaan (Tanpa batas waktu)
                      </label>
                      <label className="block inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={asRequireCamera}
                          onChange={(e) => setAsRequireCamera(e.target.checked)}
                          className="accent-indigo-600 rounded"
                        />
                        Wajib ON Kamera &amp; Deteksi Cheating AI
                      </label>
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Soal &amp; Instruksi Praktikum Jaringan (tampil di sidebar simulator mahasiswa)
                      </label>
                      <textarea
                        rows={4}
                        required
                        value={asLabInstructions}
                        onChange={(e) => setAsLabInstructions(e.target.value)}
                        placeholder={
                          "Contoh:\n1. Tambahkan 2 PC, 1 Switch, dan 1 Router.\n2. Konfigurasi PC1 (192.168.1.10/24, GW 192.168.1.1) dan PC2 (192.168.2.10/24, GW 192.168.2.1).\n3. Konfigurasi Router fa0/0 (192.168.1.1) dan fa0/1 (192.168.2.1) lalu aktifkan (no shutdown).\n4. Lakukan uji Ping dari PC1 ke PC2 hingga berhasil, lalu klik Kumpulkan."
                        }
                        className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Status Publikasi Praktikum
                      </label>
                      <select
                        value={asPublishNow ? "published" : "draft"}
                        onChange={(e) => setAsPublishNow(e.target.value === "published")}
                        className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                      >
                        <option value="draft">
                          Simpan Draft (Belum Dimulai — TIDAK tampil di mahasiswa)
                        </option>
                        <option value="published">
                          Langsung Mulai (Tampil di mahasiswa sekarang)
                        </option>
                      </select>
                    </div>
                  </>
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
                const isUnlimitedLab =
                  (a.type === "network_lab" || a.type === "diagram_lab") &&
                  (!a.duration_minutes || a.duration_minutes <= 0);
                const isPastDue = !isUnlimitedLab && new Date(a.due_date) < new Date();
                const submittedAttempts = myAttempts.filter(
                  (at) => at.assessment_id === a.id && at.status === "submitted"
                );
                const latestAttempt = submittedAttempts[0];
                const extraRec = myExtraAttempts.find((ex) => ex.assessment_id === a.id);
                const allowedAttempts =
                  (a.max_attempts || 1) + (extraRec?.extra_attempts || 0);
                const canRetake = submittedAttempts.length < allowedAttempts;
                const submission = mySubmissions.find((s) => s.assessment_id === a.id);
                const labSubmission = myLabSubmissions.find((l) => l.assessment_id === a.id);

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
                              : a.type === "network_lab"
                              ? "bg-cyan-50 text-cyan-800"
                              : a.type === "diagram_lab"
                              ? "bg-purple-50 text-purple-800"
                              : "bg-emerald-50 text-emerald-700"
                          }`}
                        >
                          {a.type === "quiz"
                            ? "Kuis / Soal"
                            : a.type === "network_lab"
                            ? "Praktikum Jaringan"
                            : a.type === "diagram_lab"
                            ? "Praktikum Diagram (Draw.io)"
                            : "Penugasan Upload"}
                        </span>
                        {a.type === "quiz" && (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600">
                            {a.shuffle_questions !== false ? "Soal Acak" : "Soal Urut"}
                          </span>
                        )}
                        {a.type === "quiz" && a.reference_assessment_id && (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-purple-50 text-purple-700">
                            Acuan Laporan (Gemini AI)
                          </span>
                        )}
                        {a.type === "assignment" && (
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                              a.submission_mode === "group"
                                ? "bg-purple-50 text-purple-700"
                                : "bg-slate-100 text-slate-600"
                            }`}
                          >
                            {a.submission_mode === "group" ? "Kelompok (Drive)" : "Individu (Drive)"}
                          </span>
                        )}
                        {a.type !== "assignment" && a.require_camera !== false && (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700">
                            Wajib Kamera
                          </span>
                        )}
                        {canManage &&
                          (a.type === "quiz" ||
                            a.type === "network_lab" ||
                            a.type === "diagram_lab") && (
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                              a.is_published
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-amber-100 text-amber-800"
                            }`}
                          >
                            {a.is_published
                              ? "Ujian Aktif (Tampil di Mahasiswa)"
                              : "Draft (Belum Dimulai — Tersembunyi)"}
                          </span>
                        )}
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
                        {(a.type === "quiz" || a.type === "network_lab") &&
                          (a.duration_minutes ? (
                            <span className="text-xs text-slate-500">
                              · {a.duration_minutes} menit
                              {a.type === "quiz" &&
                                ` (PG: ${a.mc_seconds ?? 60}dtk/soal, Essay: ${
                                  a.essay_seconds ?? 180
                                }dtk/soal)`}
                            </span>
                          ) : a.type === "network_lab" ? (
                            <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
                              Tanpa Batas Waktu
                            </span>
                          ) : null)}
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
                            {!a.is_published ? (
                              <button
                                type="button"
                                onClick={() => handleTogglePublish(a, true)}
                                disabled={togglingPublishId === a.id}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer shadow-xs"
                              >
                                {togglingPublishId === a.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Play className="w-3.5 h-3.5" />
                                )}
                                Mulai Ujian
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleTogglePublish(a, false)}
                                disabled={togglingPublishId === a.id}
                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-60 text-slate-700 text-xs font-semibold cursor-pointer"
                              >
                                <Lock className="w-3.5 h-3.5" />
                                Jadikan Draft
                              </button>
                            )}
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
                        ) : a.type === "network_lab" || a.type === "diagram_lab" ? (
                          <>
                            {!a.is_published ? (
                              <button
                                type="button"
                                onClick={() => handleTogglePublish(a, true)}
                                disabled={togglingPublishId === a.id}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer shadow-xs"
                              >
                                <Play className="w-3.5 h-3.5" />
                                Mulai Praktikum
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleTogglePublish(a, false)}
                                disabled={togglingPublishId === a.id}
                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-60 text-slate-700 text-xs font-semibold cursor-pointer"
                              >
                                <Lock className="w-3.5 h-3.5" />
                                Jadikan Draft
                              </button>
                            )}
                            <Link
                              href={`/courses/${course.id}/assessments/${a.id}/${
                                a.type === "diagram_lab" ? "diagram" : "lab"
                              }?preview=true`}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-cyan-50 hover:bg-cyan-100 text-cyan-800 text-xs font-semibold"
                            >
                              <Network className="w-3.5 h-3.5" />
                              {a.type === "diagram_lab" ? "Testing Diagram" : "Testing Lab"}
                            </Link>
                            <Link
                              href={`/courses/${course.id}/assessments/${a.id}/results`}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold"
                            >
                              <History className="w-3.5 h-3.5" />
                              Lihat &amp; Nilai
                            </Link>
                          </>
                        ) : (
                          <>
                            <Link
                              href={`/courses/${course.id}/assessments/${a.id}/results`}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-semibold"
                            >
                              <History className="w-3.5 h-3.5" />
                              {a.submission_mode === "group"
                                ? "Kelola Kelompok & Pengumpulan"
                                : "Lihat Pengumpulan"}
                            </Link>
                            <button
                              type="button"
                              onClick={() => openEditTimeModal(a)}
                              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-semibold cursor-pointer"
                              title="Edit waktu pengumpulan, batas file & rubrik penilaian"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                              Edit Waktu &amp; Rubrik
                            </button>
                          </>
                        )}
                        {(a.type === "quiz" ||
                          a.type === "network_lab" ||
                          a.type === "diagram_lab") && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleToggleCamera(a)}
                              disabled={togglingCameraId === a.id}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-semibold cursor-pointer transition ${
                                a.require_camera !== false
                                  ? "bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200"
                                  : "bg-slate-100 hover:bg-slate-200 text-slate-600"
                              }`}
                              title={
                                a.require_camera !== false
                                  ? "Klik untuk menonaktifkan wajib kamera"
                                  : "Klik untuk mengaktifkan wajib kamera AI"
                              }
                            >
                              {togglingCameraId === a.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : a.require_camera !== false ? (
                                <Camera className="w-3.5 h-3.5" />
                              ) : (
                                <CameraOff className="w-3.5 h-3.5" />
                              )}
                              {a.require_camera !== false ? "Kamera: ON" : "Kamera: OFF"}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleRemoteCheck(a)}
                              disabled={togglingRemoteId === a.id}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-semibold cursor-pointer transition ${
                                a.require_remote_check !== false
                                  ? "bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200"
                                  : "bg-slate-100 hover:bg-slate-200 text-slate-600"
                              }`}
                              title={
                                a.require_remote_check !== false
                                  ? "Klik untuk menonaktifkan tombol geser CDP / cek remote"
                                  : "Klik untuk mengaktifkan tombol geser CDP / cek remote"
                              }
                            >
                              {togglingRemoteId === a.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : a.require_remote_check !== false ? (
                                <ShieldCheck className="w-3.5 h-3.5" />
                              ) : (
                                <ShieldOff className="w-3.5 h-3.5" />
                              )}
                              {a.require_remote_check !== false
                                ? "Geser CDP: ON"
                                : "Geser CDP: OFF"}
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditTimeModal(a)}
                              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 text-xs font-semibold cursor-pointer"
                              title="Edit waktu & pengaturan"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                              Edit Waktu
                            </button>
                          </>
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
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {a.type === "quiz" ? (
                          <>
                            {latestAttempt && (
                              <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-700 text-xs font-semibold">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Skor: {latestAttempt.total_score}/{latestAttempt.max_score} (
                                {submittedAttempts.length}/{allowedAttempts}x)
                              </span>
                            )}
                            {canRetake && !isPastDue ? (
                              <Link
                                href={`/courses/${course.id}/assessments/${a.id}/take`}
                                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
                              >
                                <Play className="w-3.5 h-3.5" />
                                {submittedAttempts.length > 0
                                  ? `Kerjakan Lagi (${submittedAttempts.length + 1}/${allowedAttempts})`
                                  : "Kerjakan Soal"}
                              </Link>
                            ) : !latestAttempt && isPastDue ? (
                              <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 text-slate-500 text-xs font-semibold">
                                <Lock className="w-3.5 h-3.5" />
                                Melewati Due Date
                              </span>
                            ) : null}
                          </>
                        ) : a.type === "network_lab" || a.type === "diagram_lab" ? (
                          <Link
                            href={`/courses/${course.id}/assessments/${a.id}/${
                              a.type === "diagram_lab" ? "diagram" : "lab"
                            }`}
                            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold ${
                              labSubmission?.status === "submitted"
                                ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                : isPastDue
                                ? "bg-slate-100 text-slate-500"
                                : a.type === "diagram_lab"
                                ? "bg-purple-600 hover:bg-purple-700 text-white"
                                : "bg-cyan-600 hover:bg-cyan-700 text-white"
                            }`}
                          >
                            <Network className="w-3.5 h-3.5" />
                            {labSubmission?.status === "submitted"
                              ? labSubmission.grade !== null
                                ? `Lihat Hasil · Nilai: ${labSubmission.grade}`
                                : "Lihat Pekerjaan Terkumpul"
                              : labSubmission?.status === "draft"
                              ? a.type === "diagram_lab"
                                ? "Lanjutkan Draft Diagram"
                                : "Lanjutkan Draft Lab"
                              : isPastDue
                              ? "Tenggat Berakhir"
                              : a.type === "diagram_lab"
                              ? "Kerjakan Praktikum Diagram"
                              : "Kerjakan Praktikum Jaringan"}
                          </Link>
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
          {/* PANEL TAMBAHKAN MAHASISWA YANG SUDAH ADA DI DATABASE */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-semibold text-slate-900 flex items-center gap-2">
                  <UserCheck className="w-5 h-5 text-indigo-600" />
                  Tambahkan Mahasiswa yang Sudah Ada di Database
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Pilih mahasiswa yang sudah terdaftar di sistem untuk langsung dimasukkan ke matakuliah ini atau ke beberapa matakuliah sekaligus.
                </p>
              </div>
              <button
                type="button"
                onClick={handleEnrollExistingStudents}
                disabled={
                  dbEnrollLoading ||
                  selectedDbStudents.length === 0 ||
                  selectedTargetCourses.length === 0
                }
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold shrink-0 cursor-pointer"
              >
                {dbEnrollLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <UserCheck className="w-4 h-4" />
                )}
                Daftarkan ({selectedDbStudents.length} Mhs → {selectedTargetCourses.length} Matkul)
              </button>
            </div>

            {dbEnrollMsg && (
              <div
                className={`p-3 rounded-xl text-xs font-medium flex items-center gap-2 ${
                  dbEnrollMsg.type === "success"
                    ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                    : "bg-red-50 text-red-700 border border-red-200"
                }`}
              >
                {dbEnrollMsg.type === "success" ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                {dbEnrollMsg.text}
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Pilih Mahasiswa dari Database */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="p-3 bg-slate-50 border-b border-slate-200 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-700 uppercase">
                      1. Pilih Mahasiswa ({selectedDbStudents.length}/{allStudents.length})
                    </span>
                    <button
                      type="button"
                      onClick={toggleAllFilteredDbStudents}
                      className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 cursor-pointer"
                    >
                      Pilih / Batal Semua
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <div className="relative flex-1 min-w-[130px]">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={dbStudentSearch}
                        onChange={(e) => setDbStudentSearch(e.target.value)}
                        placeholder="Cari nama / NIM..."
                        className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                      />
                    </div>
                    <select
                      value={dbProdiFilter}
                      onChange={(e) => setDbProdiFilter(e.target.value)}
                      className="px-2 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                    >
                      <option value="all">Semua Prodi</option>
                      {uniqueDbProdi.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                    <select
                      value={dbKelasFilter}
                      onChange={(e) => setDbKelasFilter(e.target.value)}
                      className="px-2 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                    >
                      <option value="all">Semua Kelas</option>
                      {uniqueDbKelas.map((k) => (
                        <option key={k} value={k}>
                          {k}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
                  {filteredDbStudents.length === 0 ? (
                    <p className="p-4 text-xs text-slate-500 text-center">
                      Belum ada mahasiswa di database yang cocok.
                    </p>
                  ) : (
                    filteredDbStudents.map((s) => {
                      const checked = selectedDbStudents.includes(s.id);
                      const alreadyInThisCourse = enrolledStudentIds.has(s.id);
                      return (
                        <label
                          key={s.id}
                          className={`flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs cursor-pointer hover:bg-slate-50 ${
                            checked ? "bg-indigo-50/60" : ""
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleDbStudent(s.id)}
                              className="accent-indigo-600"
                            />
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-900 truncate">
                                {s.full_name}
                              </p>
                              <p className="text-slate-500 font-mono text-[11px] truncate">
                                {s.nim || s.email}
                                {s.prodi ? ` · ${s.prodi}` : ""}
                                {s.kelas ? ` · ${s.kelas}` : ""}
                              </p>
                            </div>
                          </div>
                          {alreadyInThisCourse && (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-semibold shrink-0">
                              Di matkul ini
                            </span>
                          )}
                        </label>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Pilih Matakuliah Tujuan (Bisa Lebih dari 1) */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="p-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700 uppercase">
                    2. Matakuliah Tujuan ({selectedTargetCourses.length}/{managedCourses.length})
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedTargetCourses(
                        selectedTargetCourses.length === managedCourses.length
                          ? [course.id]
                          : managedCourses.map((c) => c.id)
                      )
                    }
                    className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 cursor-pointer"
                  >
                    Pilih Semua Matkul
                  </button>
                </div>
                <div className="max-h-64 overflow-y-auto divide-y divide-slate-100">
                  {managedCourses.map((mc) => {
                    const checked = selectedTargetCourses.includes(mc.id);
                    return (
                      <label
                        key={mc.id}
                        className={`flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs cursor-pointer hover:bg-slate-50 ${
                          checked ? "bg-emerald-50/60" : ""
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleTargetCourse(mc.id)}
                            className="accent-emerald-600"
                          />
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 truncate">
                              <span className="font-mono text-indigo-700 mr-1.5">
                                {mc.code}
                              </span>
                              {mc.name}
                            </p>
                            <p className="text-[11px] text-slate-500">{mc.semester || "-"}</p>
                          </div>
                        </div>
                        {mc.id === course.id && (
                          <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-semibold shrink-0">
                            Aktif
                          </span>
                        )}
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* PANEL TAMBAH MAHASISWA MANUAL (TANPA EXCEL) */}
          <form
            onSubmit={handleManualAddStudent}
            className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4"
          >
            <div>
              <h2 className="font-semibold text-slate-900 flex items-center gap-2">
                <UserPlus className="w-5 h-5 text-indigo-600" />
                Tambah Mahasiswa Manual (Tanpa Upload Excel)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Jika NIM sudah ada di database, mahasiswa otomatis masuk ke matakuliah ini tanpa membuat akun baru. Jika belum ada, akun baru dibuat otomatis (password: <code className="bg-slate-100 px-1 rounded">Mhs&lt;NIM&gt;</code>).
              </p>
            </div>

            {manualMsg && (
              <div
                className={`p-3 rounded-xl text-xs font-medium flex items-center gap-2 ${
                  manualMsg.type === "success"
                    ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                    : "bg-red-50 text-red-700 border border-red-200"
                }`}
              >
                {manualMsg.type === "success" ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                {manualMsg.text}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nama Lengkap
                </label>
                <input
                  type="text"
                  required
                  value={manualName}
                  onChange={(e) => setManualName(e.target.value)}
                  placeholder="Contoh: Budi Santoso"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">NIM</label>
                <input
                  type="text"
                  required
                  value={manualNim}
                  onChange={(e) => setManualNim(e.target.value)}
                  placeholder="Contoh: 202401010"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Prodi</label>
                <input
                  type="text"
                  value={manualProdi}
                  onChange={(e) => setManualProdi(e.target.value)}
                  placeholder="Sistem Informasi"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Kelas</label>
                <input
                  type="text"
                  value={manualKelas}
                  onChange={(e) => setManualKelas(e.target.value)}
                  placeholder="Kelas A"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={manualLoading}
                  className="w-full py-2 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  {manualLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <UserPlus className="w-4 h-4" />
                  )}
                  Tambah
                </button>
              </div>
            </div>
          </form>

          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-semibold text-slate-900 flex items-center gap-2">
                  <FileSpreadsheet className="w-5 h-5 text-emerald-600" />
                  Import Data Mahasiswa dari Excel
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Upload file Excel (.xlsx) berisi kolom <strong>Nama</strong>,{" "}
                  <strong>NIM</strong>, dan <strong>Prodi</strong> (opsional). Mahasiswa yang sudah ada di database otomatis dimasukkan ke matakuliah ini tanpa membuat data baru.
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
                    <th className="px-5 py-3">Prodi</th>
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
                        <td className="px-5 py-3 text-xs text-slate-700">
                          <p>{st?.prodi || "-"}</p>
                          {st?.kelas && (
                            <p className="text-[11px] font-semibold text-indigo-600">
                              {st.kelas}
                            </p>
                          )}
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
                      <td colSpan={5} className="px-5 py-8 text-center text-slate-500">
                        Belum ada mahasiswa yang terdaftar. Silakan tambahkan dari database, form manual, atau import Excel di atas.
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
      {/* MODAL EDIT WAKTU PENGERJAAN (QUIZ & PRAKTIKUM JARINGAN) */}
      {editingTimeAsmt && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEditTime}
            className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-md p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-bold text-slate-900">Edit Waktu Pengerjaan</h3>
                <p className="text-xs text-slate-500">{editingTimeAsmt.title}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingTimeAsmt(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Batas Waktu (Due Date)
                </label>
                <input
                  type="datetime-local"
                  required
                  value={editTimeDueDate}
                  onChange={(e) => setEditTimeDueDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              {editingTimeAsmt.type === "assignment" ? (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Maksimal Ukuran File Upload (MB)
                    </label>
                    <input
                      type="number"
                      min={0.5}
                      max={15}
                      step={0.5}
                      value={editMaxFileMb}
                      onChange={(e) => setEditMaxFileMb(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                    />
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Rentang yang didukung: 0.5 MB hingga 15 MB (upload langsung ke Google Drive).
                    </p>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Rubrik Penilaian (Acuan Mahasiswa, Dosen &amp; Gemini AI)
                    </label>
                    <textarea
                      rows={5}
                      value={editGradingRubric}
                      onChange={(e) => setEditGradingRubric(e.target.value)}
                      placeholder={
                        "Contoh:\n1. Kelengkapan isi & kesesuaian topik (40%)\n2. Analisis & ketepatan hasil (35%)\n3. Kerapian format & referensi (25%)"
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                </div>
              ) : (
                <>
                  <div className="space-y-2">
                    <label className="block text-xs font-medium text-slate-700">
                      Durasi Pengerjaan (Menit)
                    </label>
                    <input
                      type="number"
                      required={!(editingTimeAsmt.type === "network_lab" && editTimeUnlimited)}
                      disabled={editingTimeAsmt.type === "network_lab" && editTimeUnlimited}
                      min={5}
                      max={300}
                      value={editTimeDuration}
                      onChange={(e) => setEditTimeDuration(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm disabled:bg-slate-100 disabled:text-slate-400"
                    />
                    {(editingTimeAsmt.type === "network_lab" ||
                      editingTimeAsmt.type === "diagram_lab") && (
                      <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={editTimeUnlimited}
                          onChange={(e) => setEditTimeUnlimited(e.target.checked)}
                          className="accent-indigo-600 rounded"
                        />
                        Nonaktifkan waktu pengerjaan (Tanpa batas waktu)
                      </label>
                    )}
                  </div>

                  <div className="space-y-1.5 pt-1">
                    <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={editTimeRequireCamera}
                        onChange={(e) => setEditTimeRequireCamera(e.target.checked)}
                        className="accent-indigo-600 rounded"
                      />
                      Wajib ON Kamera &amp; Deteksi AI (Menunduk / Memotret Layar)
                    </label>
                    <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={editTimeRequireRemote}
                        onChange={(e) => setEditTimeRequireRemote(e.target.checked)}
                        className="accent-indigo-600 rounded"
                      />
                      Aktifkan Tombol Geser CDP &amp; Cek Remote Browser
                    </label>
                    {editingTimeAsmt.type === "quiz" && (
                      <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={editTimeShuffle}
                          onChange={(e) => setEditTimeShuffle(e.target.checked)}
                          className="accent-indigo-600 rounded"
                        />
                        Acak urutan soal untuk mahasiswa
                      </label>
                    )}
                  </div>
                </>
              )}

              {editingTimeAsmt.type === "quiz" && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Acuan Penugasan Google Drive (Koreksi Essay Gemini AI)
                  </label>
                  <select
                    value={editRefAssessmentId}
                    onChange={(e) => setEditRefAssessmentId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                  >
                    <option value="">
                      Otomatis (Penugasan Drive terbaru di matakuliah ini)
                    </option>
                    {assessments
                      .filter((a) => a.type === "assignment")
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.title} ({a.submission_mode === "group" ? "Kelompok" : "Individu"})
                        </option>
                      ))}
                  </select>
                </div>
              )}

              {editingTimeAsmt.type === "quiz" && (
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Waktu Soal PG (Detik)
                    </label>
                    <input
                      type="number"
                      required
                      min={10}
                      max={600}
                      value={editTimeMcSecs}
                      onChange={(e) => setEditTimeMcSecs(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Waktu Soal Essay (Detik)
                    </label>
                    <input
                      type="number"
                      required
                      min={15}
                      max={1800}
                      value={editTimeEssaySecs}
                      onChange={(e) => setEditTimeEssaySecs(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setEditingTimeAsmt(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingTime}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {savingTime ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                Simpan Waktu
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
