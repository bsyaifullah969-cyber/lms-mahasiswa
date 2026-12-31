"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { detectAiEssay, recommendEssayGrade } from "@/lib/aiDetector";
import DiagramEditorCanvas, { parseDiagramJson } from "@/components/DiagramEditorCanvas";
import EmbeddedCiscoSim, { parseTopologyJson } from "@/components/EmbeddedCiscoSim";
import type {
  Assessment,
  AssessmentGroup,
  AssignmentSubmission,
  NetworkLabSubmission,
  Profile,
  Question,
  QuizAnswer,
  QuizAttempt,
  QuizExtraAttempt,
} from "@/types/database";
import {
  ArrowLeft,
  EyeOff,
  CheckCircle2,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Download,
  Save,
  ShieldCheck,
  Clock,
  RotateCcw,
  Check,
  Loader2,
  Bot,
  Trash2,
  Network,
  Sparkles,
  Terminal,
  Camera,
  X,
  Users,
  Crown,
  Plus,
  FileSpreadsheet,
  Upload,
} from "lucide-react";

interface Props {
  courseId: string;
  courseName: string;
  currentUserId: string;
  assessment: Assessment;
  initialAttempts: QuizAttempt[];
  initialExtraAttempts: QuizExtraAttempt[];
  questions: Question[];
  initialAnswers: QuizAnswer[];
  initialSubmissions: AssignmentSubmission[];
  initialLabSubmissions: NetworkLabSubmission[];
  initialGroups?: AssessmentGroup[];
  enrolledStudents?: Profile[];
  courseAssignments?: Assessment[];
}

export default function AssessmentResultsClient({
  courseId,
  courseName,
  currentUserId,
  assessment,
  initialAttempts,
  initialExtraAttempts,
  questions,
  initialAnswers,
  initialSubmissions,
  initialLabSubmissions,
  initialGroups = [],
  enrolledStudents = [],
  courseAssignments = [],
}: Props) {
  const router = useRouter();
  const [attempts, setAttempts] = useState<QuizAttempt[]>(initialAttempts);
  const [extraAttempts, setExtraAttempts] =
    useState<QuizExtraAttempt[]>(initialExtraAttempts);
  const [answers, setAnswers] = useState<QuizAnswer[]>(initialAnswers);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showTestAttempts, setShowTestAttempts] = useState<boolean>(true);
  const [essayScores, setEssayScores] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [geminiGradingId, setGeminiGradingId] = useState<string | null>(null);
  const [geminiSubId, setGeminiSubId] = useState<string | null>(null);
  const [geminiAllSubsLoading, setGeminiAllSubsLoading] = useState<boolean>(false);

  // State Kelola Kelompok (Penugasan Kelompok: Dosen pilih Ketua Kelompok + Import Excel NIM || Nama)
  const [groups, setGroups] = useState<AssessmentGroup[]>(initialGroups);
  const [newGroupName, setNewGroupName] = useState<string>(
    `Kelompok ${initialGroups.length + 1}`
  );
  const [newGroupLeaderId, setNewGroupLeaderId] = useState<string>("");
  const [groupSaving, setGroupSaving] = useState(false);

  // State Import Excel Kelompok (NIM || Nama || Kelompok)
  const [parsedGroupRows, setParsedGroupRows] = useState<
    {
      groupName: string;
      nim: string;
      nama: string;
      roleLabel: "Ketua" | "Anggota";
      matchedStudent: Profile | null;
      error: string | null;
    }[]
  >([]);
  const [groupImportLoading, setGroupImportLoading] = useState(false);
  const [groupImportMsg, setGroupImportMsg] = useState<string | null>(null);

  // State Waktu Pengumpulan, Rubrik Penilaian & Batas File (khusus assessment penugasan — bisa ditambah & diedit Dosen)
  const [dueDateInput, setDueDateInput] = useState<string>(() => {
    const d = new Date(assessment.due_date);
    if (Number.isNaN(d.getTime())) return "";
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
      d.getHours()
    )}:${pad(d.getMinutes())}`;
  });
  const [rubricText, setRubricText] = useState<string>(assessment.grading_rubric || "");
  const [maxFileMbInput, setMaxFileMbInput] = useState<string>(
    String(assessment.max_file_size_mb ?? 15)
  );
  const [savingRubric, setSavingRubric] = useState<boolean>(false);
  const [rubricSavedMsg, setRubricSavedMsg] = useState<string | null>(null);

  async function handleSaveRubric() {
    if (!dueDateInput) {
      alert("Batas waktu pengumpulan wajib diisi.");
      return;
    }
    setSavingRubric(true);
    setRubricSavedMsg(null);
    const clampedMaxMb = Math.min(15, Math.max(0.5, Number(maxFileMbInput) || 15));
    const supabase = createClient();
    const { error } = await supabase
      .from("assessments")
      .update({
        due_date: new Date(dueDateInput).toISOString(),
        grading_rubric: rubricText.trim() || null,
        max_file_size_mb: clampedMaxMb,
      })
      .eq("id", assessment.id);
    setSavingRubric(false);
    if (error) {
      alert("Gagal menyimpan pengaturan penugasan: " + error.message);
      return;
    }
    setMaxFileMbInput(String(clampedMaxMb));
    setRubricSavedMsg("Waktu pengumpulan, batas file & rubrik berhasil disimpan!");
    setTimeout(() => setRubricSavedMsg(null), 3000);
    router.refresh();
  }

  // State Acuan Penugasan Drive untuk Koreksi Essay Gemini AI (pada Quiz)
  const [refAssessmentId, setRefAssessmentId] = useState<string>(
    assessment.reference_assessment_id || ""
  );
  const [savingRefAsmt, setSavingRefAsmt] = useState(false);

  async function handleUpdateReferenceAssessment(nextId: string) {
    setSavingRefAsmt(true);
    const supabase = createClient();
    const { error } = await supabase
      .from("assessments")
      .update({ reference_assessment_id: nextId || null })
      .eq("id", assessment.id);
    setSavingRefAsmt(false);
    if (error) {
      alert("Gagal menyimpan acuan penugasan Drive: " + error.message);
      return;
    }
    setRefAssessmentId(nextId);
    router.refresh();
  }

  async function handleDownloadGroupTemplate() {
    const XLSX = await import("xlsx");
    const sample = [
      { NIM: "2301001", Nama: "Budi Santoso", Kelompok: "Kelompok 1" },
      { NIM: "2301002", Nama: "Siti Aminah", Kelompok: "Kelompok 1" },
      { NIM: "2301003", Nama: "Andi Wijaya", Kelompok: "Kelompok 2" },
      { NIM: "2301004", Nama: "Dewi Lestari", Kelompok: "Kelompok 2" },
    ];
    const ws = XLSX.utils.json_to_sheet(sample);
    ws["!cols"] = [{ wch: 18 }, { wch: 30 }, { wch: 18 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Kelompok");
    XLSX.writeFile(wb, "template_kelompok.xlsx");
  }

  function handleGroupExcelChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setGroupImportMsg(null);

    const reader = new FileReader();
    reader.onload = async (evt) => {
      const XLSX = await import("xlsx");
      const data = evt.target?.result;
      const wb = XLSX.read(data, { type: "array" });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);

      const alreadyAssignedIds = new Set<string>();
      const existingGroupNames = new Set<string>();
      groups.forEach((g) => {
        existingGroupNames.add(g.name.trim().toLowerCase());
        alreadyAssignedIds.add(g.leader_id);
        (g.members || []).forEach((m) => alreadyAssignedIds.add(m.student_id));
      });
      const seenInFile = new Set<string>();
      const seenGroupLeaderInFile = new Set<string>();

      const parsed = rawRows
        .map((row) => {
          const entries = Object.entries(row).map(([k, v]) => ({
            norm: k.toLowerCase().replace(/[^a-z0-9]/g, ""),
            val: String(v ?? "").trim(),
          }));
          const nim =
            entries.find((en) => ["nim", "npm", "nrp", "nomormahasiswa"].includes(en.norm))
              ?.val || "";
          const nama =
            entries.find((en) =>
              ["nama", "namalengkap", "namamahasiswa", "name", "fullname"].includes(en.norm)
            )?.val || "";
          const kelompokRaw =
            entries.find((en) =>
              ["kelompok", "namakelompok", "group", "groupname", "grup", "tim"].includes(en.norm)
            )?.val || "";

          if (!nim && !nama && !kelompokRaw) return null;

          const groupName = /^\d+$/.test(kelompokRaw)
            ? `Kelompok ${kelompokRaw}`
            : kelompokRaw;
          const normGroup = groupName.trim().toLowerCase();

          const matched =
            (nim
              ? enrolledStudents.find(
                  (s) => (s.nim || "").trim().toLowerCase() === nim.toLowerCase()
                )
              : undefined) ||
            (nama
              ? enrolledStudents.find(
                  (s) => s.full_name.trim().toLowerCase() === nama.toLowerCase()
                )
              : undefined) ||
            null;

          let error: string | null = null;
          if (!groupName) {
            error = "Kolom Kelompok kosong";
          } else if (!matched) {
            error = "Mahasiswa tidak ditemukan di matakuliah ini";
          } else if (alreadyAssignedIds.has(matched.id)) {
            error = "Sudah tergabung di kelompok lain";
          } else if (seenInFile.has(matched.id)) {
            error = "Duplikat dalam file Excel";
          } else {
            seenInFile.add(matched.id);
          }

          let roleLabel: "Ketua" | "Anggota" = "Anggota";
          if (!error && normGroup) {
            if (!existingGroupNames.has(normGroup) && !seenGroupLeaderInFile.has(normGroup)) {
              roleLabel = "Ketua";
              seenGroupLeaderInFile.add(normGroup);
            }
          }

          return {
            groupName: groupName || "-",
            nim: nim || matched?.nim || "-",
            nama: nama || matched?.full_name || "-",
            roleLabel,
            matchedStudent: matched,
            error,
          };
        })
        .filter((r): r is NonNullable<typeof r> => r !== null);

      setParsedGroupRows(parsed);
    };
    reader.readAsArrayBuffer(file);
  }

  async function handleConfirmImportGroups() {
    const valid = parsedGroupRows.filter((r) => !r.error && r.matchedStudent);
    if (valid.length === 0) {
      alert("Tidak ada baris valid untuk diimpor.");
      return;
    }
    setGroupImportLoading(true);
    setGroupImportMsg(null);
    try {
      const res = await fetch("/api/dosen/import-groups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          assessmentId: assessment.id,
          rows: valid.map((r) => ({
            studentId: r.matchedStudent!.id,
            groupName: r.groupName,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || "Gagal mengimpor kelompok dari Excel.");
        setGroupImportLoading(false);
        return;
      }

      const refreshed = (data.groups as AssessmentGroup[]) || [];
      setGroups(refreshed);
      setNewGroupName(`Kelompok ${refreshed.length + 1}`);
      setParsedGroupRows([]);
      setGroupImportMsg(
        `Berhasil membentuk ${data.createdGroupsCount || 0} kelompok baru & menambahkan ${
          data.addedMembersCount || 0
        } anggota dari Excel!`
      );
      router.refresh();
    } catch (err) {
      alert(err instanceof Error ? err.message : "Terjadi kesalahan jaringan saat import.");
    } finally {
      setGroupImportLoading(false);
    }
  }

  async function handleCreateGroup(e: React.FormEvent) {
    e.preventDefault();
    if (!newGroupName.trim() || !newGroupLeaderId) {
      alert("Nama kelompok dan Ketua Kelompok wajib dipilih.");
      return;
    }
    setGroupSaving(true);
    const supabase = createClient();
    const { data, error } = await supabase
      .from("assessment_groups")
      .insert({
        assessment_id: assessment.id,
        name: newGroupName.trim(),
        leader_id: newGroupLeaderId,
      })
      .select(
        "*, leader:profiles!assessment_groups_leader_id_fkey(*), members:assessment_group_members(*, student:profiles!assessment_group_members_student_id_fkey(*))"
      )
      .single();
    setGroupSaving(false);
    if (error) {
      alert("Gagal membuat kelompok: " + error.message);
      return;
    }
    const created = data as unknown as AssessmentGroup;
    setGroups((prev) => [...prev, created]);
    setNewGroupName(`Kelompok ${groups.length + 2}`);
    setNewGroupLeaderId("");
    router.refresh();
  }

  async function handleDeleteGroup(groupId: string) {
    if (!confirm("Hapus kelompok ini beserta daftar anggotanya?")) return;
    const supabase = createClient();
    const { error } = await supabase
      .from("assessment_groups")
      .delete()
      .eq("id", groupId);
    if (error) {
      alert("Gagal menghapus kelompok: " + error.message);
      return;
    }
    setGroups((prev) => prev.filter((g) => g.id !== groupId));
    router.refresh();
  }

  async function handleGeminiGradeSingle(
    attempt: QuizAttempt,
    question: Question,
    ans: QuizAnswer | undefined
  ) {
    if (!ans) {
      alert("Mahasiswa belum memiliki rekaman jawaban untuk soal ini.");
      return;
    }
    const key = `${attempt.id}_${question.id}`;
    setGeminiGradingId(key);
    try {
      const res = await fetch("/api/ai/grade-essay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          assessmentId: assessment.id,
          studentId: attempt.student_id,
          attemptId: attempt.id,
          persistToDb: true,
          items: [
            {
              answerId: ans.id,
              questionId: question.id,
              questionText: question.question_text,
              referenceAnswer: question.reference_answer || null,
              studentAnswer: ans.essay_answer || "",
              maxPoints: question.points,
            },
          ],
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || "Gagal mengoreksi dengan Gemini AI.");
        setGeminiGradingId(null);
        return;
      }
      const graded = data.results?.[0];
      if (graded) {
        setEssayScores((prev) => ({ ...prev, [key]: String(graded.score) }));
        setAnswers((prev) =>
          prev.map((a) =>
            a.id === ans.id
              ? { ...a, points_awarded: graded.score, ai_feedback: graded.feedback }
              : a
          )
        );
        router.refresh();
      }
    } catch (err) {
      alert(err instanceof Error ? err.message : "Error koneksi Gemini AI.");
    } finally {
      setGeminiGradingId(null);
    }
  }

  async function handleGeminiGradeSubmission(subId: string) {
    setGeminiSubId(subId);
    try {
      const res = await fetch("/api/ai/grade-assignment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ submissionId: subId }),
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || "Gagal menilai penugasan dengan Gemini AI.");
        return;
      }
      setSubGrades((prev) => ({
        ...prev,
        [subId]: { grade: String(data.grade), feedback: data.feedback || "" },
      }));
      setSubmissions((prev) =>
        prev.map((s) =>
          s.id === subId
            ? { ...s, grade: data.grade, feedback: data.feedback || null }
            : s
        )
      );
      router.refresh();
    } catch (err) {
      alert(err instanceof Error ? err.message : "Terjadi kesalahan koneksi Gemini AI.");
    } finally {
      setGeminiSubId(null);
    }
  }

  async function handleGeminiGradeAllSubmissions() {
    const targets = submissions.filter((s) => s.grade === null);
    const list = targets.length > 0 ? targets : submissions;
    if (list.length === 0) return;
    if (
      !confirm(
        `Nilai ${list.length} pengumpulan tugas ${
          targets.length > 0 ? "yang belum dinilai " : ""
        }secara otomatis menggunakan Gemini AI (membaca langsung file Google Drive)?`
      )
    )
      return;

    setGeminiAllSubsLoading(true);
    for (const sub of list) {
      await handleGeminiGradeSubmission(sub.id);
    }
    setGeminiAllSubsLoading(false);
  }

  // State Kesempatan Quiz Global
  const [maxAttempts, setMaxAttempts] = useState<string>(
    String(assessment.max_attempts || 1)
  );
  const [savingMaxAttempts, setSavingMaxAttempts] = useState(false);
  const [grantingStudentId, setGrantingStudentId] = useState<string | null>(null);

  // State Input Pengurangan Nilai (Penalti) per Attempt sebelum Approve
  const [penaltyInputs, setPenaltyInputs] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    initialAttempts.forEach((a) => {
      const awaySecs = computeAwaySeconds(a);
      const defaultPen = a.penalty_approved
        ? Number(a.penalty_points || 0)
        : awaySecs * 5;
      init[a.id] = String(defaultPen);
    });
    return init;
  });
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [deletingAttemptId, setDeletingAttemptId] = useState<string | null>(null);

  async function handleDeleteAttempt(attempt: QuizAttempt, studentName: string) {
    if (
      !confirm(
        `Hapus histori pengerjaan Quiz milik "${studentName}"? Semua jawaban & log pada percobaan ini akan dihapus permanen.`
      )
    )
      return;

    setDeletingAttemptId(attempt.id);
    const supabase = createClient();
    const { error } = await supabase
      .from("quiz_attempts")
      .delete()
      .eq("id", attempt.id);

    setDeletingAttemptId(null);
    if (error) {
      alert("Gagal menghapus histori pengerjaan: " + error.message);
      return;
    }

    setAttempts((prev) => prev.filter((a) => a.id !== attempt.id));
    setAnswers((prev) => prev.filter((ans) => ans.attempt_id !== attempt.id));
    if (expandedId === attempt.id) setExpandedId(null);
    router.refresh();
  }

  // State Penugasan
  const [submissions, setSubmissions] =
    useState<AssignmentSubmission[]>(initialSubmissions);
  const [subGrades, setSubGrades] = useState<
    Record<string, { grade: string; feedback: string }>
  >(() => {
    const init: Record<string, { grade: string; feedback: string }> = {};
    initialSubmissions.forEach((s) => {
      init[s.id] = {
        grade: s.grade !== null ? String(s.grade) : "",
        feedback: s.feedback || "",
      };
    });
    return init;
  });

  // State Praktikum Jaringan
  const [labSubmissions, setLabSubmissions] =
    useState<NetworkLabSubmission[]>(initialLabSubmissions);
  const [expandedCliLabId, setExpandedCliLabId] = useState<string | null>(null);
  const [lightboxImg, setLightboxImg] = useState<{ src: string; caption: string } | null>(
    null
  );
  const [labGrades, setLabGrades] = useState<
    Record<string, { grade: string; feedback: string }>
  >(() => {
    const init: Record<string, { grade: string; feedback: string }> = {};
    initialLabSubmissions.forEach((l) => {
      init[l.id] = {
        grade: l.grade !== null ? String(l.grade) : "",
        feedback: l.feedback || "",
      };
    });
    return init;
  });

  async function handleSaveLabGrade(labId: string) {
    setSavingId(labId);
    const supabase = createClient();
    const g = labGrades[labId];
    const numericGrade = g?.grade !== "" ? Number(g.grade) : null;

    const { error } = await supabase
      .from("network_lab_submissions")
      .update({
        grade: numericGrade,
        feedback: g?.feedback || null,
      })
      .eq("id", labId);

    setSavingId(null);
    if (error) {
      alert("Gagal menyimpan nilai praktikum jaringan: " + error.message);
      return;
    }

    setLabSubmissions((prev) =>
      prev.map((l) =>
        l.id === labId
          ? { ...l, grade: numericGrade, feedback: g?.feedback || null }
          : l
      )
    );
    alert("Nilai & feedback Praktikum Jaringan tersimpan!");
    router.refresh();
  }

  async function handleDeleteLabSubmission(labId: string, studentName: string) {
    if (
      !confirm(
        `Hapus pengumpulan Praktikum Jaringan milik "${studentName}" agar mahasiswa bisa mengerjakan ulang?`
      )
    )
      return;
    const supabase = createClient();
    const { error } = await supabase
      .from("network_lab_submissions")
      .delete()
      .eq("id", labId);
    if (error) {
      alert("Gagal menghapus pengumpulan lab: " + error.message);
      return;
    }
    setLabSubmissions((prev) => prev.filter((l) => l.id !== labId));
    router.refresh();
  }

  function computeAwaySeconds(a: QuizAttempt): number {
    if (a.total_away_seconds && a.total_away_seconds > 0) {
      return a.total_away_seconds;
    }
    if (Array.isArray(a.activity_logs)) {
      return a.activity_logs.reduce((sum, l) => sum + (Number(l.away_seconds) || 0), 0);
    }
    return 0;
  }

  // Simpan Maksimal Kesempatan Quiz Global
  async function handleSaveMaxAttempts() {
    const val = Math.max(1, Number(maxAttempts) || 1);
    setSavingMaxAttempts(true);
    const supabase = createClient();
    const { error } = await supabase
      .from("assessments")
      .update({ max_attempts: val })
      .eq("id", assessment.id);
    setSavingMaxAttempts(false);
    if (error) {
      alert("Gagal menyimpan maksimal kesempatan: " + error.message);
      return;
    }
    setMaxAttempts(String(val));
    alert(`Maksimal kesempatan pengerjaan diubah menjadi ${val} kali untuk semua mahasiswa.`);
    router.refresh();
  }

  // Tambah +1 Kesempatan Khusus untuk 1 Mahasiswa
  async function handleGrantExtraAttempt(studentId: string, studentName: string) {
    setGrantingStudentId(studentId);
    const supabase = createClient();
    const existing = extraAttempts.find((e) => e.student_id === studentId);
    const nextExtra = (existing?.extra_attempts || 0) + 1;

    const { data, error } = await supabase
      .from("quiz_extra_attempts")
      .upsert(
        {
          assessment_id: assessment.id,
          student_id: studentId,
          extra_attempts: nextExtra,
          granted_by: currentUserId,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "assessment_id,student_id" }
      )
      .select()
      .single();

    setGrantingStudentId(null);
    if (error) {
      alert("Gagal menambahkan kesempatan: " + error.message);
      return;
    }

    setExtraAttempts((prev) => {
      const others = prev.filter((e) => e.student_id !== studentId);
      return [...others, data as QuizExtraAttempt];
    });
    alert(`Berhasil menambahkan +1 kesempatan mengerjakan Quiz untuk ${studentName}!`);
    router.refresh();
  }

  // Approve Pengurangan Nilai (Penalti Pindah Tab / Input Manual Dosen)
  async function handleApprovePenalty(attempt: QuizAttempt) {
    const rawVal = penaltyInputs[attempt.id];
    const penaltyVal = Math.max(0, Number(rawVal) || 0);
    const baseScore = Number(attempt.auto_score) + Number(attempt.manual_score);
    const newTotalScore = Math.max(0, baseScore - penaltyVal);

    setApprovingId(attempt.id);
    const supabase = createClient();

    const { error } = await supabase
      .from("quiz_attempts")
      .update({
        penalty_points: penaltyVal,
        penalty_approved: true,
        penalty_approved_at: new Date().toISOString(),
        total_score: newTotalScore,
      })
      .eq("id", attempt.id);

    setApprovingId(null);
    if (error) {
      alert("Gagal menyetujui pengurangan nilai: " + error.message);
      return;
    }

    setAttempts((prev) =>
      prev.map((a) =>
        a.id === attempt.id
          ? {
              ...a,
              penalty_points: penaltyVal,
              penalty_approved: true,
              penalty_approved_at: new Date().toISOString(),
              total_score: newTotalScore,
            }
          : a
      )
    );
    alert(
      `Pengurangan nilai sebesar -${penaltyVal} poin telah di-approve! Skor akhir: ${newTotalScore}.`
    );
    router.refresh();
  }

  async function handleSaveEssayGrades(attempt: QuizAttempt) {
    setSavingId(attempt.id);
    const supabase = createClient();

    const attemptAnswers = answers.filter((a) => a.attempt_id === attempt.id);
    let manualScore = 0;

    for (const q of questions) {
      if (q.type === "multiple_choice") continue;
      const ans = attemptAnswers.find((a) => a.question_id === q.id);
      if (!ans) continue;

      const key = `${attempt.id}_${q.id}`;
      const raw = essayScores[key] ?? String(ans.points_awarded ?? 0);
      const parsedVal = Number(raw) || 0;
      const pts =
        q.type === "ai_trap_essay"
          ? Math.max(-100, Math.min(100, parsedVal))
          : Math.max(0, Math.min(q.points, parsedVal));
      manualScore += pts;

      await supabase
        .from("quiz_answers")
        .update({ points_awarded: pts })
        .eq("id", ans.id);
    }

    const appliedPenalty = attempt.penalty_approved ? Number(attempt.penalty_points || 0) : 0;
    const totalScore = Math.max(
      0,
      Number(attempt.auto_score) + manualScore - appliedPenalty
    );

    const { error } = await supabase
      .from("quiz_attempts")
      .update({
        manual_score: manualScore,
        total_score: totalScore,
      })
      .eq("id", attempt.id);

    setSavingId(null);
    if (error) {
      alert("Gagal menyimpan nilai essay: " + error.message);
      return;
    }

    setAttempts((prev) =>
      prev.map((a) =>
        a.id === attempt.id
          ? { ...a, manual_score: manualScore, total_score: totalScore }
          : a
      )
    );
    setAnswers((prev) =>
      prev.map((ans) => {
        if (ans.attempt_id !== attempt.id) return ans;
        const key = `${attempt.id}_${ans.question_id}`;
        if (essayScores[key] !== undefined) {
          return { ...ans, points_awarded: Number(essayScores[key]) || 0 };
        }
        return ans;
      })
    );
    alert("Nilai Essay berhasil disimpan!");
    router.refresh();
  }

  async function handleSaveSubmissionGrade(subId: string) {
    setSavingId(subId);
    const supabase = createClient();
    const g = subGrades[subId];
    const numericGrade = g?.grade !== "" ? Number(g.grade) : null;

    const { error } = await supabase
      .from("assignment_submissions")
      .update({
        grade: numericGrade,
        feedback: g?.feedback || null,
      })
      .eq("id", subId);

    setSavingId(null);
    if (error) {
      alert("Gagal menyimpan nilai tugas: " + error.message);
      return;
    }

    setSubmissions((prev) =>
      prev.map((s) =>
        s.id === subId
          ? { ...s, grade: numericGrade, feedback: g?.feedback || null }
          : s
      )
    );
    alert("Nilai & feedback penugasan tersimpan!");
    router.refresh();
  }

  const visibleAttempts = attempts.filter((a) => showTestAttempts || !a.is_test_attempt);

  return (
    <div className="space-y-6">
      <div>
        <Link
          href={`/courses/${courseId}`}
          className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-indigo-600 mb-2"
        >
          <ArrowLeft className="w-4 h-4" /> Kembali ke {courseName}
        </Link>
        <h1 className="text-2xl font-bold text-slate-900">
          {assessment.type === "quiz"
            ? `Histori Pengerjaan, Penalti & Kesempatan: ${assessment.title}`
            : assessment.type === "network_lab"
            ? `Pengumpulan Praktikum Jaringan: ${assessment.title}`
            : assessment.type === "diagram_lab"
            ? `Pengumpulan Praktikum Diagram (Draw.io): ${assessment.title}`
            : `Pengumpulan Penugasan: ${assessment.title}`}
        </h1>
        <p className="text-sm text-slate-500">
          {assessment.type === "quiz"
            ? "Kelola kesempatan pengerjaan Quiz, koreksi Essay, serta tinjau & approve pengurangan nilai (5 poin/detik meninggalkan tab)."
            : assessment.type === "network_lab"
            ? "Buka topologi simulasi jaringan mahasiswa untuk menguji Ping/konfigurasi secara langsung, lalu berikan nilai & feedback."
            : "Unduh file penugasan mahasiswa serta berikan nilai dan catatan evaluasi."}
        </p>
      </div>

      {/* MODE QUIZ: HISTORI PENGERJAAN, KESEMPATAN & APPROVAL PENALTI */}
      {assessment.type === "quiz" ? (
        <div className="space-y-4">
          {/* Panel Pengaturan Kesempatan Pengerjaan Quiz */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <RotateCcw className="w-4 h-4 text-indigo-600" />
                <span className="text-sm font-semibold text-slate-800">
                  Maksimal Kesempatan Quiz (Global):
                </span>
              </div>
              <input
                type="number"
                min={1}
                max={10}
                value={maxAttempts}
                onChange={(e) => setMaxAttempts(e.target.value)}
                className="w-20 px-3 py-1.5 rounded-xl border border-slate-300 text-sm"
              />
              <button
                type="button"
                onClick={handleSaveMaxAttempts}
                disabled={savingMaxAttempts}
                className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {savingMaxAttempts ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                Simpan
              </button>
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={showTestAttempts}
                onChange={(e) => setShowTestAttempts(e.target.checked)}
                className="accent-indigo-600"
              />
              Tampilkan hasil Testing Dosen
            </label>
          </div>

          {/* ACUAN PENUGASAN GOOGLE DRIVE UNTUK KOREKSI OTOMATIS GEMINI AI */}
          {courseAssignments.length > 0 && (
            <div className="bg-purple-50/70 rounded-2xl border border-purple-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <p className="text-xs font-bold text-purple-950 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-purple-600" />
                  Acuan Penugasan Google Drive (Koreksi Otomatis Essay Gemini AI)
                </p>
                <p className="text-[11px] text-purple-800">
                  Rekomendasi nilai essay Gemini otomatis mengacu pada file penugasan mahasiswa di
                  Google Drive (PDF/DOCX/Gambar) sehingga Dosen tidak perlu cek ulang manual.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <select
                  value={refAssessmentId}
                  disabled={savingRefAsmt}
                  onChange={(e) => handleUpdateReferenceAssessment(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-purple-300 bg-white text-xs font-medium text-slate-800 max-w-xs"
                >
                  <option value="">
                    Otomatis (Penugasan Drive terbaru di matakuliah ini)
                  </option>
                  {courseAssignments.map((ca) => (
                    <option key={ca.id} value={ca.id}>
                      {ca.title} ({ca.submission_mode === "group" ? "Kelompok" : "Individu"})
                    </option>
                  ))}
                </select>
                {savingRefAsmt && <Loader2 className="w-4 h-4 animate-spin text-purple-600" />}
              </div>
            </div>
          )}

          {visibleAttempts.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
              Belum ada mahasiswa yang mengerjakan soal ini.
            </div>
          ) : (
            <div className="space-y-3">
              {visibleAttempts.map((at) => {
                const st = Array.isArray(at.student) ? at.student[0] : at.student;
                const isExpanded = expandedId === at.id;
                const attemptAnswers = answers.filter((a) => a.attempt_id === at.id);
                const awaySeconds = computeAwaySeconds(at);
                const suggestedPenalty = awaySeconds * 5;
                const extraRec = extraAttempts.find((e) => e.student_id === at.student_id);
                const extraCount = extraRec?.extra_attempts || 0;

                return (
                  <div
                    key={at.id}
                    className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden"
                  >
                    <div className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-bold text-slate-900">
                            {st?.full_name || "Pengguna"}
                          </h3>
                          {st?.nim && (
                            <span className="font-mono text-xs bg-slate-100 text-slate-600 px-2 py-0.5 rounded">
                              {st.nim}
                            </span>
                          )}
                          {st?.prodi && (
                            <span className="text-[11px] bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded-full font-medium">
                              {st.prodi}
                            </span>
                          )}
                          {st?.kelas && (
                            <span className="text-[11px] bg-slate-100 text-slate-700 px-2 py-0.5 rounded-full font-semibold">
                              {st.kelas}
                            </span>
                          )}
                          {at.is_test_attempt && (
                            <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-semibold">
                              Testing Dosen
                            </span>
                          )}
                          {extraCount > 0 && (
                            <span className="px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 text-[11px] font-semibold">
                              +{extraCount} Kesempatan Tambahan
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5" />
                          Mulai:{" "}
                          {new Date(at.started_at).toLocaleString("id-ID", {
                            day: "numeric",
                            month: "short",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                          {at.submitted_at &&
                            ` · Selesai: ${new Date(at.submitted_at).toLocaleTimeString("id-ID", {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}`}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5">
                        {/* Badge Deteksi Agent AI / Honeypot */}
                        {(at.activity_logs || []).some(
                          (l) => l.event === "ai_agent_detected"
                        ) && (
                          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border bg-red-600 border-red-700 text-white shadow-xs">
                            <Bot className="w-4 h-4" />
                            Agent AI Terdeteksi!
                          </div>
                        )}

                        {/* Badge Deteksi Pindah Halaman & Detik */}
                        <div
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border ${
                            at.tab_switch_count > 0 || awaySeconds > 0
                              ? at.penalty_approved
                                ? "bg-amber-50 border-amber-200 text-amber-800"
                                : "bg-red-50 border-red-200 text-red-700"
                              : "bg-emerald-50 border-emerald-200 text-emerald-700"
                          }`}
                        >
                          {at.tab_switch_count > 0 || awaySeconds > 0 ? (
                            <>
                              <AlertTriangle className="w-4 h-4" />
                              {at.tab_switch_count}x ({awaySeconds} dtk)
                              {at.penalty_approved
                                ? ` · Penalti -${at.penalty_points}`
                                : ` · Saran -${suggestedPenalty}`}
                            </>
                          ) : (
                            <>
                              <ShieldCheck className="w-4 h-4" />
                              Aman (0 dtk)
                            </>
                          )}
                        </div>

                        {/* Skor */}
                        <div className="px-3.5 py-1.5 rounded-xl bg-indigo-50 text-indigo-800 text-xs font-bold">
                          Skor: {at.total_score} / {at.max_score}
                        </div>

                        {/* Tombol +1 Kesempatan Khusus Mahasiswa */}
                        {!at.is_test_attempt && (
                          <button
                            type="button"
                            onClick={() =>
                              handleGrantExtraAttempt(
                                at.student_id,
                                st?.full_name || "Mahasiswa"
                              )
                            }
                            disabled={grantingStudentId === at.student_id}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-purple-50 hover:bg-purple-100 text-purple-700 text-xs font-semibold cursor-pointer"
                            title="Berikan +1 kesempatan mengerjakan ulang Quiz ini"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            +1 Kesempatan
                          </button>
                        )}

                        <button
                          onClick={() => setExpandedId(isExpanded ? null : at.id)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
                        >
                          Detail &amp; Approval
                          {isExpanded ? (
                            <ChevronUp className="w-4 h-4" />
                          ) : (
                            <ChevronDown className="w-4 h-4" />
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            handleDeleteAttempt(at, st?.full_name || "Pengguna")
                          }
                          disabled={deletingAttemptId === at.id}
                          className="p-1.5 rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 disabled:opacity-50 transition cursor-pointer"
                          title="Hapus histori pengerjaan ini"
                        >
                          {deletingAttemptId === at.id ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Trash2 className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Panel Detail: Approval Penalti, Log Anti-Cheat & Jawaban */}
                    {isExpanded && (
                      <div className="border-t border-slate-200 bg-slate-50/70 p-5 space-y-6">
                        {/* RINGKASAN ALASAN DETEKSI AGENT AI (MUNCUL JELAS DI ATAS BILA TERDETEKSI) */}
                        {(() => {
                          const aiAgentLogs = (at.activity_logs || []).filter(
                            (l) => l.event === "ai_agent_detected"
                          );
                          if (aiAgentLogs.length === 0) return null;
                          return (
                            <div className="bg-red-50 rounded-xl border-2 border-red-300 p-4 space-y-2">
                              <h4 className="text-xs font-bold uppercase tracking-wider text-red-900 flex items-center gap-1.5">
                                <Bot className="w-4 h-4 text-red-600" />
                                Alasan Terdeteksi Agent AI ({aiAgentLogs.length} kejadian)
                              </h4>
                              <ul className="space-y-1.5 text-xs text-red-900">
                                {aiAgentLogs.map((log, idx) => (
                                  <li
                                    key={idx}
                                    className="bg-white/90 border border-red-200 rounded-lg px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1"
                                  >
                                    <span className="font-medium">
                                      {log.detail ||
                                        "Aktivitas otomasi / Honeypot / input sintetis terdeteksi."}
                                    </span>
                                    <span className="text-[11px] font-mono text-red-600 shrink-0">
                                      {new Date(log.timestamp).toLocaleTimeString("id-ID")}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          );
                        })()}

                        {/* PANEL PENGURANGAN NILAI & APPROVAL DOSEN */}
                        <div className="bg-white rounded-xl border border-amber-200 p-4 space-y-3">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div>
                              <h4 className="text-xs font-bold uppercase tracking-wider text-amber-900 flex items-center gap-1.5">
                                <AlertTriangle className="w-4 h-4 text-amber-600" />
                                Pengurangan Nilai Meninggalkan Tab (5 Poin / Detik)
                              </h4>
                              <p className="text-xs text-slate-600 mt-0.5">
                                Total meninggalkan tab:{" "}
                                <strong>{awaySeconds} detik</strong> → Pengurangan otomatis:{" "}
                                <strong className="text-red-700">
                                  -{suggestedPenalty} poin
                                </strong>
                                . Anda dapat mengubah nominal pengurangan sebelum klik Approve.
                              </p>
                            </div>
                            {at.penalty_approved ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 text-xs font-bold shrink-0">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Sudah Di-approve (-{at.penalty_points} poin)
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 text-xs font-bold shrink-0">
                                Menunggu Approval Dosen
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-end gap-3 pt-1">
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                Pengurangan Nilai (Poin)
                              </label>
                              <input
                                type="number"
                                min={0}
                                value={
                                  penaltyInputs[at.id] ?? String(suggestedPenalty)
                                }
                                onChange={(e) =>
                                  setPenaltyInputs((prev) => ({
                                    ...prev,
                                    [at.id]: e.target.value,
                                  }))
                                }
                                className="w-32 px-3 py-1.5 rounded-xl border border-slate-300 text-sm font-mono"
                              />
                            </div>

                            <div className="text-xs text-slate-600 pb-2">
                              Simulasi Skor Akhir:{" "}
                              <strong className="text-indigo-700">
                                {Math.max(
                                  0,
                                  Number(at.auto_score) +
                                    Number(at.manual_score) -
                                    Math.max(
                                      0,
                                      Number(
                                        penaltyInputs[at.id] ?? suggestedPenalty
                                      ) || 0
                                    )
                                )}
                              </strong>{" "}
                              / {at.max_score}
                            </div>

                            <button
                              type="button"
                              onClick={() => handleApprovePenalty(at)}
                              disabled={approvingId === at.id}
                              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                            >
                              {approvingId === at.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Check className="w-3.5 h-3.5" />
                              )}
                              {at.penalty_approved
                                ? "Perbarui & Approve Ulang"
                                : "Approve Pengurangan Nilai"}
                            </button>
                          </div>
                        </div>

                        {/* Log Aktivitas Meninggalkan Halaman */}
                        <div className="space-y-2">
                          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                            <EyeOff className="w-4 h-4 text-red-600" />
                            Log Histori Aktivitas &amp; Deteksi Meninggalkan Halaman
                          </h4>
                          {!at.activity_logs || at.activity_logs.length === 0 ? (
                            <p className="text-xs text-slate-500">Tidak ada log aktivitas.</p>
                          ) : (
                            <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100 max-h-56 overflow-y-auto">
                              {at.activity_logs.map((log, i) => {
                                const isViolation =
                                  log.event === "tab_hidden" ||
                                  log.event === "window_blur" ||
                                  log.event === "split_screen" ||
                                  log.event === "fullscreen_exit" ||
                                  log.event === "paste_blocked" ||
                                  log.event === "face_missing" ||
                                  log.event === "face_mismatch" ||
                                  log.event === "looking_down" ||
                                  log.event === "phone_detected" ||
                                  log.event === "camera_off" ||
                                  log.event === "ai_agent_detected";
                                return (
                                  <div
                                    key={i}
                                    className={`px-4 py-2.5 text-xs space-y-2 ${
                                      isViolation
                                        ? "bg-red-50/70 text-red-800"
                                        : "text-slate-700"
                                    }`}
                                  >
                                    <div className="flex items-center justify-between gap-4">
                                      <div>
                                        <span className="font-semibold">
                                          {log.event === "tab_hidden"
                                            ? "⚠️ Pindah Tab / Minimize"
                                            : log.event === "window_blur"
                                            ? "⚠️ Keluar Jendela Browser"
                                            : log.event === "split_screen"
                                            ? "🚫 Split-Screen / Dual Window Terdeteksi"
                                            : log.event === "fullscreen_exit"
                                            ? "🚫 Keluar Mode Layar Penuh"
                                            : log.event === "paste_blocked"
                                            ? "🚫 Percobaan Paste Diblokir"
                                            : log.event === "face_missing"
                                            ? "👤 Kamera AI: Wajah Hilang dari Layar"
                                            : log.event === "face_mismatch"
                                            ? "🚨 Kamera AI: Wajah Tidak Cocok dengan Foto Profil (Indikasi Joki)"
                                            : log.event === "looking_down"
                                            ? "📷 Kamera AI: Terdeteksi Menunduk / Menoleh"
                                            : log.event === "phone_detected"
                                            ? "📱 Kamera AI: Indikasi Memotret Layar / HP / >1 Wajah"
                                            : log.event === "camera_off"
                                            ? "🎥 Kamera AI: Kamera Mati / Tertutup"
                                            : log.event === "ai_agent_detected"
                                            ? "🤖 KEAMANAN: Agent AI / Honeypot / Input Sintetis Terdeteksi!"
                                            : log.event === "tab_returned"
                                            ? "↩️ Kembali ke Halaman Soal"
                                            : log.event === "quiz_started"
                                            ? "▶️ Mulai Mengerjakan"
                                            : "✅ Mengumpulkan Jawaban"}
                                        </span>
                                        {log.detail && (
                                          <span className="ml-2 text-slate-500">
                                            — {log.detail}
                                          </span>
                                        )}
                                      </div>
                                      <span className="font-mono text-[11px] text-slate-500 shrink-0">
                                        {new Date(log.timestamp).toLocaleTimeString("id-ID")}
                                      </span>
                                    </div>
                                    {(log.webcam_snapshot || log.screen_snapshot) && (
                                      <div className="flex flex-wrap gap-2 pt-1">
                                        {log.webcam_snapshot && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setLightboxImg({
                                                src: log.webcam_snapshot!,
                                                caption: `Foto Kamera — ${log.detail || log.event} (${new Date(
                                                  log.timestamp
                                                ).toLocaleTimeString("id-ID")})`,
                                              })
                                            }
                                            className="group relative rounded-lg overflow-hidden border border-red-200 bg-slate-900 cursor-pointer"
                                            title="Klik untuk memperbesar foto kamera"
                                          >
                                            <img
                                              src={log.webcam_snapshot}
                                              alt="Bukti Kamera"
                                              className="w-28 h-20 object-cover group-hover:opacity-90"
                                            />
                                            <span className="absolute bottom-0 inset-x-0 bg-black/70 text-white text-[9px] px-1 py-0.5 text-center">
                                              Foto Kamera
                                            </span>
                                          </button>
                                        )}
                                        {log.screen_snapshot && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setLightboxImg({
                                                src: log.screen_snapshot!,
                                                caption: `Screenshot Layar — ${log.detail || log.event} (${new Date(
                                                  log.timestamp
                                                ).toLocaleTimeString("id-ID")})`,
                                              })
                                            }
                                            className="group relative rounded-lg overflow-hidden border border-indigo-200 bg-slate-900 cursor-pointer"
                                            title="Klik untuk memperbesar screenshot layar"
                                          >
                                            <img
                                              src={log.screen_snapshot}
                                              alt="Bukti Screenshot Layar"
                                              className="w-36 h-20 object-cover group-hover:opacity-90"
                                            />
                                            <span className="absolute bottom-0 inset-x-0 bg-indigo-900/80 text-white text-[9px] px-1 py-0.5 text-center">
                                              Screenshot Layar
                                            </span>
                                          </button>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        {/* Jawaban Mahasiswa & Penilaian Essay */}
                        <div className="space-y-3">
                          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                            Detail Jawaban (PG: {at.auto_score} | Essay: {at.manual_score} | Penalti Approved:{" "}
                            {at.penalty_approved ? `-${at.penalty_points}` : "0"})
                          </h4>
                          {questions.map((q, idx) => {
                            const ans = attemptAnswers.find((a) => a.question_id === q.id);
                            const scoreKey = `${at.id}_${q.id}`;
                            return (
                              <div
                                key={q.id}
                                className="bg-white rounded-xl border border-slate-200 p-4 space-y-2 text-sm"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-semibold text-slate-900">
                                    #{idx + 1}. {q.question_text}
                                  </span>
                                  <span className="text-xs text-slate-500 shrink-0">
                                    Maks {q.points} poin
                                  </span>
                                </div>

                                {q.type === "multiple_choice" ? (
                                  <div className="flex flex-wrap items-center gap-3 text-xs">
                                    <span>
                                      Jawaban:{" "}
                                      <strong className="font-mono">
                                        {ans?.selected_option || "(Kosong)"}
                                      </strong>
                                    </span>
                                    <span>
                                      Kunci:{" "}
                                      <strong className="font-mono">{q.correct_option}</strong>
                                    </span>
                                    <span
                                      className={`px-2 py-0.5 rounded-full font-semibold ${
                                        ans?.is_correct
                                          ? "bg-emerald-50 text-emerald-700"
                                          : "bg-red-50 text-red-700"
                                      }`}
                                    >
                                      {ans?.is_correct
                                        ? `Benar (+${ans.points_awarded})`
                                        : "Salah (0)"}
                                    </span>
                                  </div>
                                ) : q.type === "diagram_sim" || q.type === "cisco_sim" ? (
                                  <div className="space-y-3">
                                    {q.type === "diagram_sim" ? (
                                      <DiagramEditorCanvas
                                        value={parseDiagramJson(ans?.essay_answer)}
                                        readOnly
                                        heightClass="h-[360px]"
                                      />
                                    ) : (
                                      <EmbeddedCiscoSim
                                        value={parseTopologyJson(ans?.essay_answer)}
                                        readOnly
                                        heightClass="h-[360px]"
                                      />
                                    )}
                                    <div className="flex items-center gap-2">
                                      <label className="text-xs font-medium text-slate-600">
                                        Nilai Simulasi (0–{q.points}):
                                      </label>
                                      <input
                                        type="number"
                                        min={0}
                                        max={q.points}
                                        value={
                                          essayScores[scoreKey] ??
                                          String(ans?.points_awarded ?? 0)
                                        }
                                        onChange={(e) =>
                                          setEssayScores((prev) => ({
                                            ...prev,
                                            [scoreKey]: e.target.value,
                                          }))
                                        }
                                        className="w-24 px-2.5 py-1 rounded-lg border border-slate-300 text-xs"
                                      />
                                    </div>
                                  </div>
                                ) : (
                                  (() => {
                                    const pasteBlockedCount = (at.activity_logs || []).filter(
                                      (l) => l.event === "paste_blocked"
                                    ).length;
                                    const ai = detectAiEssay(ans?.essay_answer, {
                                      pasteBlockedCount,
                                      tabSwitchCount: at.tab_switch_count,
                                    });
                                    const aiGrade = recommendEssayGrade(
                                      q.question_text,
                                      ans?.essay_answer,
                                      q.points,
                                      ai,
                                      q.reference_answer
                                    );
                                    const aiStyle =
                                      ai.level === "high"
                                        ? "bg-red-50 border-red-200 text-red-800"
                                        : ai.level === "medium"
                                        ? "bg-amber-50 border-amber-200 text-amber-900"
                                        : "bg-emerald-50 border-emerald-200 text-emerald-800";

                                    return (
                                      <div className="space-y-2.5">
                                        <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800 whitespace-pre-wrap">
                                          <p className="text-[10px] font-bold uppercase text-slate-500 mb-1">
                                            Jawaban Mahasiswa:
                                          </p>
                                          {ans?.essay_answer || "(Tidak dijawab)"}
                                        </div>

                                        {q.reference_answer && (
                                          <div className="p-3 rounded-lg bg-emerald-50/70 border border-emerald-200 text-xs text-emerald-950 whitespace-pre-wrap">
                                            <p className="text-[10px] font-bold uppercase text-emerald-700 mb-1">
                                              Kunci Jawaban Uraian Dosen (Acuan AI):
                                            </p>
                                            {q.reference_answer}
                                          </div>
                                        )}

                                        {/* Panel Deteksi AI untuk Jawaban Uraian */}
                                        {ans?.essay_answer && (
                                          <div
                                            className={`p-3 rounded-xl border text-xs space-y-1 ${aiStyle}`}
                                          >
                                            <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
                                              <span className="inline-flex items-center gap-1.5">
                                                <Bot className="w-4 h-4" />
                                                Deteksi AI (Uraian): {ai.label}
                                              </span>
                                              <span className="font-mono px-2 py-0.5 rounded-full bg-white/70">
                                                Skor AI: {ai.score}%
                                              </span>
                                            </div>
                                            {ai.reasons.length > 0 && (
                                              <ul className="list-disc pl-4 space-y-0.5 text-[11px] opacity-90">
                                                {ai.reasons.map((r, rIdx) => (
                                                  <li key={rIdx}>{r}</li>
                                                ))}
                                              </ul>
                                            )}
                                          </div>
                                        )}

                                        {/* Panel Rekomendasi Penilaian dari AI & Gemini */}
                                        <div className="p-3 rounded-xl border border-indigo-200 bg-indigo-50/70 text-indigo-950 text-xs space-y-2">
                                          <div className="flex flex-wrap items-center justify-between gap-2">
                                            <span className="inline-flex items-center gap-1.5 font-bold text-indigo-900">
                                              <Sparkles className="w-4 h-4 text-indigo-600" />
                                              Koreksi AI / Gemini:{" "}
                                              {ans?.points_awarded ?? aiGrade.recommendedScore} /{" "}
                                              {q.points} poin ({aiGrade.category})
                                            </span>
                                            <div className="flex flex-wrap items-center gap-1.5">
                                              <button
                                                type="button"
                                                disabled={geminiGradingId === scoreKey}
                                                onClick={() =>
                                                  handleGeminiGradeSingle(at, q, ans)
                                                }
                                                className="px-2.5 py-1 rounded-lg bg-purple-600 hover:bg-purple-700 disabled:opacity-60 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                                              >
                                                {geminiGradingId === scoreKey ? (
                                                  <Loader2 className="w-3 h-3 animate-spin" />
                                                ) : (
                                                  <Sparkles className="w-3 h-3" />
                                                )}
                                                Koreksi Gemini AI
                                                {assessment.reference_assessment_id
                                                  ? " (+ Laporan Kelompok)"
                                                  : ""}
                                              </button>
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  setEssayScores((prev) => ({
                                                    ...prev,
                                                    [scoreKey]: String(aiGrade.recommendedScore),
                                                  }))
                                                }
                                                className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-semibold cursor-pointer"
                                              >
                                                Terapkan Lokal ({aiGrade.recommendedScore})
                                              </button>
                                            </div>
                                          </div>
                                          {ans?.ai_feedback && (
                                            <div className="p-2.5 rounded-lg bg-white border border-purple-200 text-purple-950 text-[11px] whitespace-pre-wrap">
                                              <p className="font-bold text-purple-800 mb-0.5">
                                                Evaluasi Gemini AI:
                                              </p>
                                              {ans.ai_feedback}
                                            </div>
                                          )}
                                          <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-indigo-900/80">
                                            {aiGrade.rationale.map((line, idxLine) => (
                                              <li key={idxLine}>{line}</li>
                                            ))}
                                          </ul>
                                        </div>

                                        <div className="flex flex-wrap items-center gap-2">
                                          {q.type === "ai_trap_essay" && (
                                            <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-800 text-[11px] font-bold">
                                              🤖 Essay Jebakan AI (Tersembunyi)
                                            </span>
                                          )}
                                          <label className="text-xs font-medium text-slate-600">
                                            {q.type === "ai_trap_essay"
                                              ? `Nilai Penalti Jebakan AI (Default: ${q.points}):`
                                              : `Nilai Essay (0–${q.points}):`}
                                          </label>
                                          <input
                                            type="number"
                                            min={q.type === "ai_trap_essay" ? -100 : 0}
                                            max={q.type === "ai_trap_essay" ? 100 : q.points}
                                            value={
                                              essayScores[scoreKey] ??
                                              String(ans?.points_awarded ?? 0)
                                            }
                                            onChange={(e) =>
                                              setEssayScores((prev) => ({
                                                ...prev,
                                                [scoreKey]: e.target.value,
                                              }))
                                            }
                                            className="w-24 px-2.5 py-1 rounded-lg border border-slate-300 text-xs"
                                          />
                                        </div>
                                      </div>
                                    );
                                  })()
                                )}
                              </div>
                            );
                          })}

                          {questions.some((q) => q.type !== "multiple_choice") && (
                            <div className="flex justify-end">
                              <button
                                onClick={() => handleSaveEssayGrades(at)}
                                disabled={savingId === at.id}
                                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
                              >
                                <Save className="w-3.5 h-3.5" />
                                {savingId === at.id
                                  ? "Menyimpan..."
                                  : "Simpan Penilaian Essay"}
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : assessment.type === "network_lab" || assessment.type === "diagram_lab" ? (
        /* MODE NETWORK LAB: DAFTAR PENGUMPULAN TOPOLOGI MAHASISWA */
        <div className="space-y-3">
          {labSubmissions.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
              Belum ada mahasiswa yang mengerjakan atau mengumpulkan Praktikum Jaringan ini.
            </div>
          ) : (
            labSubmissions.map((lab) => {
              const st = Array.isArray(lab.student) ? lab.student[0] : lab.student;
              const edit = labGrades[lab.id] || { grade: "", feedback: "" };
              const nodeCount = lab.topology?.nodes?.length || 0;
              const linkCount = lab.topology?.links?.length || 0;
              const successPings = (lab.ping_logs || []).filter((p) => p.success).length;

              return (
                <div
                  key={lab.id}
                  className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4"
                >
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-bold text-slate-900">
                          {st?.full_name || "Mahasiswa"}
                        </h3>
                        {st?.nim && (
                          <span className="font-mono text-xs bg-slate-100 text-slate-600 px-2 py-0.5 rounded">
                            {st.nim}
                          </span>
                        )}
                        {st?.kelas && (
                          <span className="text-[11px] bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded-full font-semibold">
                            {st.kelas}
                          </span>
                        )}
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            lab.status === "submitted"
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-amber-50 text-amber-700"
                          }`}
                        >
                          {lab.status === "submitted" ? "Sudah Dikumpulkan" : "Masih Draft"}
                        </span>
                        {lab.grade !== null && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-xs font-bold">
                            <CheckCircle2 className="w-3 h-3" /> Nilai: {lab.grade}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500">
                        Topologi: <strong>{nodeCount} perangkat</strong>,{" "}
                        <strong>{linkCount} kabel</strong> · Ping berhasil:{" "}
                        <strong>{successPings}x</strong> · Pelanggaran layar:{" "}
                        <strong
                          className={
                            lab.tab_switch_count > 0 ? "text-red-600" : "text-emerald-600"
                          }
                        >
                          {lab.tab_switch_count}x ({lab.total_away_seconds} dtk)
                        </strong>
                      </p>
                      <p className="text-[11px] text-slate-400">
                        Terakhir disimpan:{" "}
                        {new Date(lab.last_saved_at).toLocaleString("id-ID")}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {(() => {
                        const cliEntries = Object.entries(
                          lab.topology?.cliHistory || {}
                        ).filter(([, lines]) => Array.isArray(lines) && lines.length > 0);
                        const totalCmds = Object.values(
                          lab.topology?.cliCommands || {}
                        ).reduce((acc, arr) => acc + (Array.isArray(arr) ? arr.length : 0), 0);
                        const isCliOpen = expandedCliLabId === lab.id;
                        return (
                          <button
                            type="button"
                            onClick={() => setExpandedCliLabId(isCliOpen ? null : lab.id)}
                            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                              isCliOpen
                                ? "bg-slate-900 text-emerald-300"
                                : "bg-slate-100 hover:bg-slate-200 text-slate-800"
                            }`}
                            title="Lihat histori perintah CLI yang diketik mahasiswa"
                          >
                            <Terminal className="w-3.5 h-3.5" />
                            Lihat CLI
                            {cliEntries.length > 0 && (
                              <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-700 text-[10px] font-bold">
                                {totalCmds > 0 ? `${totalCmds}` : cliEntries.length}
                              </span>
                            )}
                          </button>
                        );
                      })()}
                      <Link
                        href={`/courses/${courseId}/assessments/${assessment.id}/${
                          assessment.type === "diagram_lab" ? "diagram" : "lab"
                        }?reviewStudentId=${lab.student_id}`}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-semibold"
                      >
                        <Network className="w-3.5 h-3.5" />
                        {assessment.type === "diagram_lab"
                          ? "Buka & Lihat Diagram"
                          : "Buka & Uji Topologi"}
                      </Link>
                      <button
                        type="button"
                        onClick={() =>
                          handleDeleteLabSubmission(lab.id, st?.full_name || "Mahasiswa")
                        }
                        className="p-2 rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                        title="Hapus pengumpulan lab ini"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* PANEL HISTORI CLI MAHASISWA */}
                  {expandedCliLabId === lab.id && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                          <Terminal className="w-4 h-4 text-emerald-600" />
                          Histori CLI Mahasiswa ({st?.full_name || "Mahasiswa"})
                        </h4>
                        <span className="text-[11px] text-slate-500">
                          Tersimpan permanen per perangkat
                        </span>
                      </div>
                      {(() => {
                        const cliEntries = Object.entries(
                          lab.topology?.cliHistory || {}
                        ).filter(([, lines]) => Array.isArray(lines) && lines.length > 0);
                        if (cliEntries.length === 0) {
                          return (
                            <p className="text-xs text-slate-500 italic bg-white p-3 rounded-lg border border-slate-200">
                              Mahasiswa belum mengetik perintah CLI pada perangkat mana pun.
                            </p>
                          );
                        }
                        return (
                          <div className="space-y-3">
                            {cliEntries.map(([nodeId, lines]) => {
                              const nd = (lab.topology?.nodes || []).find(
                                (n) => n.id === nodeId
                              );
                              const cmds = lab.topology?.cliCommands?.[nodeId] || [];
                              return (
                                <div
                                  key={nodeId}
                                  className="rounded-xl border border-slate-800 bg-slate-950 overflow-hidden"
                                >
                                  <div className="px-3.5 py-2 bg-slate-900 border-b border-slate-800 flex items-center justify-between text-xs">
                                    <span className="font-bold text-emerald-300 flex items-center gap-1.5">
                                      <Terminal className="w-3.5 h-3.5" />
                                      {nd ? `${nd.label} (${nd.type.toUpperCase()})` : nodeId}
                                    </span>
                                    <span className="text-[11px] text-slate-400">
                                      {cmds.length > 0 ? `${cmds.length} perintah · ` : ""}
                                      {lines.length} baris
                                    </span>
                                  </div>
                                  <div className="p-3 font-mono text-[11px] text-emerald-400 space-y-0.5 max-h-64 overflow-y-auto">
                                    {lines.map((line, i) => (
                                      <p key={i} className="whitespace-pre-wrap break-words">
                                        {line}
                                      </p>
                                    ))}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        );
                      })()}
                    </div>
                  )}

                  {/* GALERI BUKTI KAMERA & SCREENSHOT PELANGGARAN PRAKTIKUM */}
                  {Array.isArray(lab.activity_logs) &&
                    lab.activity_logs.some((l) => l.webcam_snapshot || l.screen_snapshot) && (
                      <div className="rounded-xl border border-red-200 bg-red-50/50 p-3 space-y-2">
                        <p className="text-xs font-bold text-red-800 flex items-center gap-1.5">
                          <Camera className="w-3.5 h-3.5" />
                          Bukti Kamera &amp; Screenshot Pelanggaran (
                          {
                            lab.activity_logs.filter(
                              (l) => l.webcam_snapshot || l.screen_snapshot
                            ).length
                          }
                          )
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {lab.activity_logs
                            .filter((l) => l.webcam_snapshot || l.screen_snapshot)
                            .map((lg, idxLg) => (
                              <div key={idxLg} className="flex gap-1.5">
                                {lg.webcam_snapshot && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setLightboxImg({
                                        src: lg.webcam_snapshot!,
                                        caption: `Foto Kamera — ${lg.detail || lg.event} (${new Date(
                                          lg.timestamp
                                        ).toLocaleTimeString("id-ID")})`,
                                      })
                                    }
                                    className="relative rounded-lg overflow-hidden border border-red-300 cursor-pointer"
                                  >
                                    <img
                                      src={lg.webcam_snapshot}
                                      alt="Kamera"
                                      className="w-24 h-16 object-cover"
                                    />
                                    <span className="absolute bottom-0 inset-x-0 bg-black/70 text-white text-[9px] px-1 text-center truncate">
                                      {lg.event}
                                    </span>
                                  </button>
                                )}
                                {lg.screen_snapshot && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setLightboxImg({
                                        src: lg.screen_snapshot!,
                                        caption: `Screenshot Layar — ${lg.detail || lg.event} (${new Date(
                                          lg.timestamp
                                        ).toLocaleTimeString("id-ID")})`,
                                      })
                                    }
                                    className="relative rounded-lg overflow-hidden border border-indigo-300 cursor-pointer"
                                  >
                                    <img
                                      src={lg.screen_snapshot}
                                      alt="Layar"
                                      className="w-28 h-16 object-cover"
                                    />
                                    <span className="absolute bottom-0 inset-x-0 bg-indigo-900/80 text-white text-[9px] px-1 text-center">
                                      Layar
                                    </span>
                                  </button>
                                )}
                              </div>
                            ))}
                        </div>
                      </div>
                    )}

                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-100">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        Nilai (0–100)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={edit.grade}
                        onChange={(e) =>
                          setLabGrades((prev) => ({
                            ...prev,
                            [lab.id]: { ...edit, grade: e.target.value },
                          }))
                        }
                        placeholder="90"
                        className="w-full px-3 py-1.5 rounded-xl border border-slate-300 text-sm"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        Feedback Dosen
                      </label>
                      <input
                        type="text"
                        value={edit.feedback}
                        onChange={(e) =>
                          setLabGrades((prev) => ({
                            ...prev,
                            [lab.id]: { ...edit, feedback: e.target.value },
                          }))
                        }
                        placeholder="Topologi & routing sudah tepat, Ping berhasil..."
                        className="w-full px-3 py-1.5 rounded-xl border border-slate-300 text-sm"
                      />
                    </div>
                    <div className="flex items-end">
                      <button
                        type="button"
                        onClick={() => handleSaveLabGrade(lab.id)}
                        disabled={savingId === lab.id}
                        className="w-full py-2 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Save className="w-3.5 h-3.5" />
                        {savingId === lab.id ? "Menyimpan..." : "Simpan Nilai"}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : (
        /* MODE ASSIGNMENT: RUBRIK PENILAIAN + KELOLA KELOMPOK (JIKA KELOMPOK) + DAFTAR PENGUMPULAN FILE GOOGLE DRIVE */
        <div className="space-y-4">
          {/* PANEL RUBRIK PENILAIAN PENUGASAN (TAMBAH & EDIT OLEH DOSEN) */}
          <div className="bg-white rounded-2xl border border-amber-200 p-5 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Pengaturan Waktu Pengumpulan, Batas File &amp; Rubrik
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Edit tenggat waktu pengumpulan, batas maksimal file (MB), serta rubrik penilaian
                  (tampil ke mahasiswa &amp; menjadi acuan <strong>Gemini AI</strong>).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5 bg-amber-50 border border-amber-200 rounded-xl px-2.5 py-1.5">
                  <label className="text-[11px] font-semibold text-amber-900 whitespace-nowrap inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" /> Batas Waktu:
                  </label>
                  <input
                    type="datetime-local"
                    value={dueDateInput}
                    onChange={(e) => setDueDateInput(e.target.value)}
                    className="px-2 py-0.5 rounded-lg border border-amber-300 bg-white text-xs font-semibold text-slate-800"
                  />
                </div>
                <div className="flex items-center gap-1.5 bg-amber-50 border border-amber-200 rounded-xl px-2.5 py-1.5">
                  <label className="text-[11px] font-semibold text-amber-900 whitespace-nowrap">
                    Maks File (MB):
                  </label>
                  <input
                    type="number"
                    min={0.5}
                    max={15}
                    step={0.5}
                    value={maxFileMbInput}
                    onChange={(e) => setMaxFileMbInput(e.target.value)}
                    className="w-16 px-2 py-0.5 rounded-lg border border-amber-300 bg-white text-xs font-semibold text-slate-800"
                  />
                </div>
                <button
                  type="button"
                  disabled={savingRubric}
                  onClick={handleSaveRubric}
                  className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {savingRubric ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  Simpan Pengaturan
                </button>
              </div>
            </div>
            <textarea
              rows={4}
              value={rubricText}
              onChange={(e) => setRubricText(e.target.value)}
              placeholder={
                "Contoh:\n1. Kelengkapan isi & kesesuaian topik (40%)\n2. Analisis & ketepatan hasil (35%)\n3. Kerapian format & referensi (25%)"
              }
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs sm:text-sm focus:ring-2 focus:ring-amber-400"
            />
            {rubricSavedMsg && (
              <p className="text-xs font-semibold text-emerald-700 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" /> {rubricSavedMsg}
              </p>
            )}
          </div>

          {assessment.submission_mode === "group" && (
            <div className="bg-white rounded-2xl border border-purple-200 p-5 shadow-xs space-y-4">
              <div>
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Users className="w-5 h-5 text-purple-600" />
                  Kelola Kelompok &amp; Pilih Ketua Kelompok
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Tentukan kelompok melalui form manual atau import Excel. Semua anggota kelompok
                  dapat mengupload file tugas ke Google Drive — jika salah satu anggota sudah
                  mengupload, anggota lain tidak perlu upload lagi.
                </p>
              </div>

              <form
                onSubmit={handleCreateGroup}
                className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-purple-50/60 p-3.5 rounded-xl border border-purple-100"
              >
                <input
                  type="text"
                  required
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  placeholder="Nama Kelompok (mis. Kelompok 1)"
                  className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs"
                />
                <select
                  required
                  value={newGroupLeaderId}
                  onChange={(e) => setNewGroupLeaderId(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs"
                >
                  <option value="">-- Pilih Ketua Kelompok --</option>
                  {enrolledStudents
                    .filter(
                      (s) =>
                        !groups.some(
                          (g) =>
                            g.leader_id === s.id ||
                            (g.members || []).some((m) => m.student_id === s.id)
                        )
                    )
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.full_name} {s.nim ? `(${s.nim})` : ""}
                      </option>
                    ))}
                </select>
                <button
                  type="submit"
                  disabled={groupSaving}
                  className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {groupSaving ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Plus className="w-3.5 h-3.5" />
                  )}
                  Buat Kelompok
                </button>
              </form>

              {/* IMPORT EXCEL KELOMPOK (Format: NIM || Nama || Kelompok) */}
              <div className="p-3.5 rounded-xl bg-emerald-50/60 border border-emerald-200 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-emerald-950 flex items-center gap-1.5">
                      <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                      Import Kelompok &amp; Anggota dari Excel
                    </p>
                    <p className="text-[11px] text-emerald-800 mt-0.5">
                      Format kolom Excel:{" "}
                      <code className="bg-white px-1.5 py-0.5 rounded border border-emerald-200 font-semibold">
                        NIM | Nama | Kelompok
                      </code>{" "}
                      (mahasiswa pertama pada setiap nama kelompok otomatis menjadi Ketua Kelompok,
                      baris berikutnya menjadi Anggota).
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleDownloadGroupTemplate}
                      className="px-3 py-1.5 rounded-lg bg-white hover:bg-emerald-100 border border-emerald-300 text-emerald-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" /> Template Excel
                    </button>
                    <label className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                      <Upload className="w-3.5 h-3.5" /> Pilih File Excel
                      <input
                        type="file"
                        accept=".xlsx,.xls,.csv"
                        onChange={handleGroupExcelChange}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>

                {groupImportMsg && (
                  <div className="p-2.5 rounded-lg bg-emerald-100 text-emerald-900 text-xs font-semibold flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 shrink-0" /> {groupImportMsg}
                  </div>
                )}

                {parsedGroupRows.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-slate-700">
                        Preview Import ({parsedGroupRows.filter((r) => !r.error).length} valid dari{" "}
                        {parsedGroupRows.length} baris)
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setParsedGroupRows([])}
                          className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
                        >
                          Batal
                        </button>
                        <button
                          type="button"
                          disabled={
                            groupImportLoading ||
                            parsedGroupRows.filter((r) => !r.error).length === 0
                          }
                          onClick={handleConfirmImportGroups}
                          className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          {groupImportLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          Import {parsedGroupRows.filter((r) => !r.error).length} Mahasiswa ke Kelompok
                        </button>
                      </div>
                    </div>
                    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-600">
                          <tr>
                            <th className="px-3 py-1.5">NIM</th>
                            <th className="px-3 py-1.5">Nama</th>
                            <th className="px-3 py-1.5">Kelompok</th>
                            <th className="px-3 py-1.5">Peran</th>
                            <th className="px-3 py-1.5">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {parsedGroupRows.map((row, idx) => (
                            <tr key={idx} className={row.error ? "bg-red-50/60" : ""}>
                              <td className="px-3 py-1.5 font-mono">{row.nim}</td>
                              <td className="px-3 py-1.5">
                                {row.matchedStudent?.full_name || row.nama}
                              </td>
                              <td className="px-3 py-1.5 font-semibold">{row.groupName}</td>
                              <td className="px-3 py-1.5">
                                {!row.error && (
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                      row.roleLabel === "Ketua"
                                        ? "bg-amber-100 text-amber-800"
                                        : "bg-slate-100 text-slate-700"
                                    }`}
                                  >
                                    {row.roleLabel}
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-1.5">
                                {row.error ? (
                                  <span className="text-red-700 font-semibold">{row.error}</span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-semibold">
                                    Valid
                                  </span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>

              {groups.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {groups.map((g) => (
                    <div
                      key={g.id}
                      className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-bold text-slate-900">{g.name}</p>
                          <p className="text-xs text-purple-800 flex items-center gap-1 mt-0.5">
                            <Crown className="w-3.5 h-3.5 text-amber-500" />
                            Ketua: <strong>{g.leader?.full_name || "Ketua"}</strong>{" "}
                            {g.leader?.nim && (
                              <span className="font-mono text-slate-500">({g.leader.nim})</span>
                            )}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteGroup(g.id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                          title="Hapus kelompok"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="text-[11px] text-slate-600">
                        <span className="font-semibold">Anggota ({(g.members || []).length}): </span>
                        {(g.members || []).length === 0
                          ? "Belum dipilih oleh Ketua Kelompok"
                          : (g.members || [])
                              .map((m) => m.student?.full_name || "Mahasiswa")
                              .join(", ")}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {submissions.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
              Belum ada mahasiswa yang mengupload penugasan ini.
            </div>
          ) : (
            <>
              <div className="bg-purple-50/70 rounded-2xl border border-purple-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold text-purple-950 flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-purple-600" />
                    Penilaian Otomatis Penugasan dengan Gemini AI (Membaca File Google Drive)
                  </p>
                  <p className="text-[11px] text-purple-800 mt-0.5">
                    Gemini AI membaca dokumen PDF/DOCX/Gambar yang dikumpulkan di Google Drive dan
                    langsung mengisi nilai (0–100) serta feedback berdasarkan instruksi penugasan.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={geminiAllSubsLoading || geminiSubId !== null}
                  onClick={handleGeminiGradeAllSubmissions}
                  className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
                >
                  {geminiAllSubsLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  {geminiAllSubsLoading
                    ? "Menilai dengan Gemini..."
                    : "Nilai Semua dengan Gemini AI"}
                </button>
              </div>
              {submissions.map((sub) => {
              const st = Array.isArray(sub.student) ? sub.student[0] : sub.student;
              const subGroup =
                groups.find(
                  (g) =>
                    g.id === sub.group_id ||
                    g.leader_id === sub.student_id ||
                    (g.members || []).some((m) => m.student_id === sub.student_id)
                ) || null;
              const edit = subGrades[sub.id] || { grade: "", feedback: "" };
              return (
                <div
                  key={sub.id}
                  className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        {subGroup && (
                          <span className="px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 text-xs font-bold">
                            {subGroup.name}
                          </span>
                        )}
                        <h3 className="font-bold text-slate-900">
                          {st?.full_name || "Mahasiswa"}
                          {subGroup
                            ? subGroup.leader_id === sub.student_id
                              ? " (Ketua · Pengumpul)"
                              : " (Anggota · Pengumpul)"
                            : ""}
                        </h3>
                        {st?.nim && (
                          <span className="font-mono text-xs bg-slate-100 text-slate-600 px-2 py-0.5 rounded">
                            {st.nim}
                          </span>
                        )}
                        {sub.grade !== null && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-xs font-semibold">
                            <CheckCircle2 className="w-3 h-3" /> Nilai: {sub.grade}
                          </span>
                        )}
                      </div>
                      {subGroup && (subGroup.members || []).length > 0 && (
                        <p className="text-xs text-purple-800 mt-1">
                          Anggota:{" "}
                          {(subGroup.members || [])
                            .map((m) => m.student?.full_name || "Mahasiswa")
                            .join(", ")}
                        </p>
                      )}
                      <p className="text-xs text-slate-500 mt-0.5">
                        Dikumpulkan{" "}
                        {new Date(sub.submitted_at).toLocaleString("id-ID", {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </p>
                      {sub.notes && (
                        <p className="text-xs text-slate-600 mt-1">Catatan: {sub.notes}</p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={geminiSubId === sub.id || geminiAllSubsLoading}
                        onClick={() => handleGeminiGradeSubmission(sub.id)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                      >
                        {geminiSubId === sub.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                        {geminiSubId === sub.id ? "Menilai..." : "Nilai Gemini AI"}
                      </button>
                      <a
                        href={sub.file_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Buka di Drive: {sub.file_name}
                      </a>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-100">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        Nilai (0–100)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={edit.grade}
                        onChange={(e) =>
                          setSubGrades((prev) => ({
                            ...prev,
                            [sub.id]: { ...edit, grade: e.target.value },
                          }))
                        }
                        placeholder="85"
                        className="w-full px-3 py-1.5 rounded-xl border border-slate-300 text-sm"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        Feedback Dosen
                      </label>
                      <input
                        type="text"
                        value={edit.feedback}
                        onChange={(e) =>
                          setSubGrades((prev) => ({
                            ...prev,
                            [sub.id]: { ...edit, feedback: e.target.value },
                          }))
                        }
                        placeholder="Bagus, analisis sudah tepat..."
                        className="w-full px-3 py-1.5 rounded-xl border border-slate-300 text-sm"
                      />
                    </div>
                    <div className="flex items-end">
                      <button
                        onClick={() => handleSaveSubmissionGrade(sub.id)}
                        disabled={savingId === sub.id}
                        className="w-full py-2 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Save className="w-3.5 h-3.5" />
                        {savingId === sub.id ? "Menyimpan..." : "Simpan Nilai"}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
            </>
          )}
        </div>
      )}
      {/* LIGHTBOX MODAL UNTUK MEMPERBESAR FOTO KAMERA / SCREENSHOT LAYAR */}
      {lightboxImg && (
        <div
          onClick={() => setLightboxImg(null)}
          className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-3xl w-full overflow-hidden shadow-2xl border border-slate-200"
          >
            <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between gap-3">
              <p className="text-xs font-semibold truncate">{lightboxImg.caption}</p>
              <button
                type="button"
                onClick={() => setLightboxImg(null)}
                className="p-1 rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 bg-slate-100 flex justify-center">
              <img
                src={lightboxImg.src}
                alt={lightboxImg.caption}
                className="max-h-[75vh] rounded-xl border border-slate-300 shadow-md object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
