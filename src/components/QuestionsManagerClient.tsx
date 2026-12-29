"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import type { Assessment, Question, QuestionType } from "@/types/database";
import {
  ArrowLeft,
  Plus,
  Trash2,
  Play,
  History,
  CheckCircle2,
  Loader2,
  ListChecks,
  AlignLeft,
  FileSpreadsheet,
  Download,
  Upload,
  Pencil,
  Save,
  X,
  Camera,
  CameraOff,
  Clock,
  ShieldCheck,
  ShieldOff,
} from "lucide-react";

interface Props {
  courseId: string;
  courseName: string;
  assessment: Assessment;
  initialQuestions: Question[];
}

interface ParsedMcqRow {
  noSoal: number;
  pertanyaan: string;
  pilihanA: string;
  pilihanB: string;
  pilihanC: string;
  pilihanD: string;
  pilihanBenar: string;
  poin: number;
  errors: string[];
}

export default function QuestionsManagerClient({
  courseId,
  courseName,
  assessment,
  initialQuestions,
}: Props) {
  const router = useRouter();
  const [questions, setQuestions] = useState<Question[]>(initialQuestions);
  const [isPublished, setIsPublished] = useState<boolean>(assessment.is_published);
  const [togglingPublish, setTogglingPublish] = useState(false);
  const [requireCamera, setRequireCamera] = useState<boolean>(
    assessment.require_camera !== false
  );
  const [togglingCamera, setTogglingCamera] = useState(false);
  const [requireRemoteCheck, setRequireRemoteCheck] = useState<boolean>(
    assessment.require_remote_check !== false
  );
  const [togglingRemote, setTogglingRemote] = useState(false);

  async function handleToggleRemoteCheck() {
    const next = !requireRemoteCheck;
    setTogglingRemote(true);
    const supabase = createClient();
    const { error } = await supabase
      .from("assessments")
      .update({ require_remote_check: next })
      .eq("id", assessment.id);
    setTogglingRemote(false);
    if (error) {
      alert("Gagal mengubah status Cek CDP/Geser: " + error.message);
      return;
    }
    setRequireRemoteCheck(next);
    router.refresh();
  }

  async function handleToggleCamera() {
    const next = !requireCamera;
    setTogglingCamera(true);
    const supabase = createClient();
    const { error } = await supabase
      .from("assessments")
      .update({ require_camera: next })
      .eq("id", assessment.id);
    setTogglingCamera(false);
    if (error) {
      alert("Gagal mengubah status kamera: " + error.message);
      return;
    }
    setRequireCamera(next);
    router.refresh();
  }

  async function handleTogglePublish(nextState: boolean) {
    if (
      !confirm(
        nextState
          ? `Mulai ujian "${assessment.title}" sekarang? Soal akan langsung tampil di halaman mahasiswa.`
          : `Sembunyikan "${assessment.title}" (jadikan Draft)? Soal tidak akan tampil di mahasiswa.`
      )
    )
      return;
    setTogglingPublish(true);
    const supabase = createClient();
    const { error } = await supabase
      .from("assessments")
      .update({ is_published: nextState })
      .eq("id", assessment.id);
    setTogglingPublish(false);
    if (error) {
      alert("Gagal mengubah status ujian: " + error.message);
      return;
    }
    setIsPublished(nextState);
    router.refresh();
  }

  // Default waktu per soal mengikuti pengaturan waktu saat pembuatan assessment
  function getDefaultSecondsForType(qType: QuestionType): number {
    const mcSec = Math.max(10, assessment.mc_seconds ?? 60);
    const essaySec = Math.max(15, assessment.essay_seconds ?? 180);
    return qType === "multiple_choice" ? mcSec : essaySec;
  }

  // State Form Tambah Soal Manual
  const [type, setType] = useState<QuestionType>("multiple_choice");
  const [questionText, setQuestionText] = useState("");
  const [points, setPoints] = useState("10");
  const [timeLimitSeconds, setTimeLimitSeconds] = useState<string>(() =>
    String(Math.max(10, assessment.mc_seconds ?? 60))
  );
  const [optA, setOptA] = useState("");
  const [optB, setOptB] = useState("");
  const [optC, setOptC] = useState("");
  const [optD, setOptD] = useState("");
  const [correctOption, setCorrectOption] = useState("A");
  const [referenceAnswer, setReferenceAnswer] = useState("");
  const [loading, setLoading] = useState(false);

  // State Import/Export Excel Soal Pilihan Ganda
  const [parsedMcq, setParsedMcq] = useState<ParsedMcqRow[]>([]);
  const [importPoints, setImportPoints] = useState("10");
  const [importLoading, setImportLoading] = useState(false);
  const [importMsg, setImportMsg] = useState<string | null>(null);

  // State Edit Soal (PG & Essay)
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [editPoints, setEditPoints] = useState("10");
  const [editTimeSeconds, setEditTimeSeconds] = useState("60");
  const [editOptA, setEditOptA] = useState("");
  const [editOptB, setEditOptB] = useState("");
  const [editOptC, setEditOptC] = useState("");
  const [editOptD, setEditOptD] = useState("");
  const [editCorrect, setEditCorrect] = useState("A");
  const [editReferenceAnswer, setEditReferenceAnswer] = useState("");
  const [editSaving, setEditSaving] = useState(false);

  const totalPoints = questions
    .filter((q) => q.type !== "ai_trap_essay")
    .reduce((acc, q) => acc + q.points, 0);
  const mcqQuestions = questions.filter((q) => q.type === "multiple_choice");
  const trapQuestions = questions.filter((q) => q.type === "ai_trap_essay");

  // --- TAMBAH SOAL MANUAL ---
  async function handleAddQuestion(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    const supabase = createClient();

    const options =
      type === "multiple_choice"
        ? [
            { key: "A", text: optA.trim() },
            { key: "B", text: optB.trim() },
            { key: "C", text: optC.trim() },
            { key: "D", text: optD.trim() },
          ].filter((o) => o.text.length > 0)
        : [];

    if (type === "multiple_choice" && options.length < 2) {
      alert("Minimal isi 2 pilihan jawaban untuk soal pilihan ganda.");
      setLoading(false);
      return;
    }

    const parsedTimeSec = Math.max(
      5,
      Number(timeLimitSeconds) || getDefaultSecondsForType(type)
    );

    const parsedPoints =
      type === "ai_trap_essay"
        ? Number.isNaN(Number(points))
          ? -10
          : Number(points)
        : Math.max(1, Number(points) || 10);

    const { data, error } = await supabase
      .from("questions")
      .insert({
        assessment_id: assessment.id,
        type,
        question_text: questionText.trim(),
        options,
        correct_option: type === "multiple_choice" ? correctOption : null,
        reference_answer: type === "essay" ? referenceAnswer.trim() || null : null,
        points: parsedPoints,
        time_limit_seconds: parsedTimeSec,
        order_index: questions.length + 1,
      })
      .select()
      .single();

    setLoading(false);
    if (error) {
      alert("Gagal menyimpan soal: " + error.message);
      return;
    }

    setQuestions((prev) => [...prev, data as Question]);
    setQuestionText("");
    setOptA("");
    setOptB("");
    setOptC("");
    setOptD("");
    setCorrectOption("A");
    setReferenceAnswer("");
    setTimeLimitSeconds(String(getDefaultSecondsForType(type)));
    router.refresh();
  }

  // --- TEMPLATE, IMPORT & EXPORT EXCEL SOAL PILIHAN GANDA ---
  async function handleDownloadQuestionTemplate() {
    const XLSX = await import("xlsx");
    const sample = [
      {
        "No Soal": 1,
        Pertanyaan: "Protokol yang digunakan untuk mentransfer halaman web secara aman adalah?",
        "Pilihan A": "HTTP",
        "Pilihan B": "HTTPS",
        "Pilihan C": "FTP",
        "Pilihan D": "SMTP",
        "Pilihan Benar": "B",
        Nilai: 10,
      },
      {
        "No Soal": 2,
        Pertanyaan: "Perangkat jaringan yang bekerja pada Layer 3 (Network Layer) OSI adalah?",
        "Pilihan A": "Hub",
        "Pilihan B": "Repeater",
        "Pilihan C": "Router",
        "Pilihan D": "Switch Layer 2",
        "Pilihan Benar": "C",
        Nilai: 15,
      },
    ];
    const ws = XLSX.utils.json_to_sheet(sample);
    ws["!cols"] = [
      { wch: 10 },
      { wch: 50 },
      { wch: 22 },
      { wch: 22 },
      { wch: 22 },
      { wch: 22 },
      { wch: 15 },
      { wch: 10 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Soal_PG");
    XLSX.writeFile(wb, `template_soal_pg.xlsx`);
  }

  async function handleExportQuestionsExcel() {
    if (mcqQuestions.length === 0) {
      alert("Belum ada soal Pilihan Ganda untuk diekspor.");
      return;
    }
    const XLSX = await import("xlsx");

    const rows = mcqQuestions.map((q, idx) => {
      const getOpt = (key: string) =>
        (q.options || []).find((o) => o.key.toUpperCase() === key)?.text || "";
      return {
        "No Soal": idx + 1,
        Pertanyaan: q.question_text,
        "Pilihan A": getOpt("A"),
        "Pilihan B": getOpt("B"),
        "Pilihan C": getOpt("C"),
        "Pilihan D": getOpt("D"),
        "Pilihan Benar": q.correct_option || "",
        Nilai: q.points,
      };
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    ws["!cols"] = [
      { wch: 10 },
      { wch: 50 },
      { wch: 22 },
      { wch: 22 },
      { wch: 22 },
      { wch: 22 },
      { wch: 15 },
      { wch: 10 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Soal_PG");
    const safeTitle = assessment.title.replace(/[^a-zA-Z0-9_-]/g, "_");
    XLSX.writeFile(wb, `soal_pg_${safeTitle}.xlsx`);
  }

  function handleExcelFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportMsg(null);

    const reader = new FileReader();
    reader.onload = async (evt) => {
      const XLSX = await import("xlsx");
      const data = evt.target?.result;
      const wb = XLSX.read(data, { type: "array" });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);

      const defaultPoin = Math.max(1, Number(importPoints) || 10);

      const parsed: ParsedMcqRow[] = rawRows
        .map((row, idx) => {
          const entries = Object.entries(row).map(([k, v]) => ({
            norm: k.toLowerCase().replace(/[^a-z0-9]/g, ""),
            val: String(v ?? "").trim(),
          }));

          const findVal = (exactKeys: string[], containsKeys: string[] = []) => {
            const exactHit = entries.find((e) => exactKeys.includes(e.norm));
            if (exactHit) return exactHit.val;
            if (containsKeys.length > 0) {
              const containsHit = entries.find((e) =>
                containsKeys.some((ck) => e.norm.includes(ck))
              );
              if (containsHit) return containsHit.val;
            }
            return "";
          };

          const noRaw = findVal(["nosoal", "no", "nomor", "nomorsoal"]);
          const pertanyaan = findVal(
            ["pertanyaan", "question", "tekssoal", "isisoal", "soal"],
            ["pertanyaan", "question"]
          );
          const pilihanA = findVal(
            ["pilihana", "opsia", "jawabana", "a"],
            ["pilihana", "opsia"]
          );
          const pilihanB = findVal(
            ["pilihanb", "opsib", "jawabanb", "b"],
            ["pilihanb", "opsib"]
          );
          const pilihanC = findVal(
            ["pilihanc", "opsic", "jawabanc", "c"],
            ["pilihanc", "opsic"]
          );
          const pilihanD = findVal(
            ["pilihand", "opsid", "jawaband", "d"],
            ["pilihand", "opsid"]
          );
          const benarRaw = findVal(
            ["pilihanbenar", "kuncijawaban", "kunci", "jawabanbenar", "benar", "jawaban"],
            ["pilihanbenar", "kunci", "benar"]
          ).toUpperCase();

          const letterMatch = benarRaw.match(/\b([ABCD])\b/) || benarRaw.match(/([ABCD])/);
          const pilihanBenar = letterMatch ? letterMatch[1] : "";

          const nilaiStr = findVal(["nilai", "poin", "bobot", "points", "skor"]);
          const hasNilaiCol = entries.some((en) =>
            ["nilai", "poin", "bobot", "points", "skor"].includes(en.norm)
          );
          const parsedNilai = nilaiStr !== "" ? Number(nilaiStr) : NaN;

          // Validasi ketat per baris
          const errors: string[] = [];
          if (!pertanyaan) errors.push("Pertanyaan kosong");
          const filledOpts = [
            { k: "A", v: pilihanA },
            { k: "B", v: pilihanB },
            { k: "C", v: pilihanC },
            { k: "D", v: pilihanD },
          ].filter((o) => o.v.length > 0);
          if (filledOpts.length < 2) errors.push("Minimal 2 opsi jawaban");
          if (!pilihanBenar) {
            errors.push("Kunci jawaban harus A/B/C/D");
          } else if (!filledOpts.some((o) => o.k === pilihanBenar)) {
            errors.push(`Opsi kunci "${pilihanBenar}" kosong`);
          }

          let finalPoin = defaultPoin;
          if (hasNilaiCol) {
            if (nilaiStr === "" || Number.isNaN(parsedNilai) || parsedNilai <= 0 || parsedNilai > 1000) {
              errors.push("Nilai harus angka 1–1000");
              finalPoin = 0;
            } else {
              finalPoin = Math.round(parsedNilai);
            }
          }

          return {
            noSoal: Number(noRaw) || idx + 1,
            pertanyaan,
            pilihanA,
            pilihanB,
            pilihanC,
            pilihanD,
            pilihanBenar: pilihanBenar || "-",
            poin: finalPoin,
            errors,
          };
        })
        .filter((r) => r.pertanyaan.length > 0 || r.pilihanA.length > 0 || r.errors.length > 0);

      setParsedMcq(parsed);
    };
    reader.readAsArrayBuffer(file);
  }

  async function handleConfirmImportMcq() {
    const validRows = parsedMcq.filter((r) => r.errors.length === 0);
    if (validRows.length === 0) {
      alert("Tidak ada baris soal yang valid untuk diimpor. Perbaiki error validasi pada file Excel terlebih dahulu.");
      return;
    }
    const invalidCount = parsedMcq.length - validRows.length;
    if (
      invalidCount > 0 &&
      !confirm(
        `Terdapat ${invalidCount} baris tidak valid (akan dilewati). Tetap impor ${validRows.length} soal yang valid?`
      )
    ) {
      return;
    }
    setImportLoading(true);
    setImportMsg(null);
    const supabase = createClient();

    const baseIndex = questions.length;
    const payload = validRows.map((r, idx) => ({
      assessment_id: assessment.id,
      type: "multiple_choice" as const,
      question_text: r.pertanyaan,
      options: [
        { key: "A", text: r.pilihanA },
        { key: "B", text: r.pilihanB },
        { key: "C", text: r.pilihanC },
        { key: "D", text: r.pilihanD },
      ].filter((o) => o.text.length > 0),
      correct_option: r.pilihanBenar,
      points: r.poin,
      time_limit_seconds: getDefaultSecondsForType("multiple_choice"),
      order_index: baseIndex + idx + 1,
    }));

    const { data, error } = await supabase
      .from("questions")
      .insert(payload)
      .select();

    setImportLoading(false);
    if (error) {
      alert("Gagal mengimpor soal: " + error.message);
      return;
    }

    setQuestions((prev) => [...prev, ...((data as Question[]) || [])]);
    setImportMsg(`${data?.length || 0} soal Pilihan Ganda berhasil diimpor dari Excel!`);
    setParsedMcq([]);
    router.refresh();
  }

  // --- EDIT SOAL (PILIHAN GANDA & ESSAY) ---
  function startEditing(q: Question) {
    setEditingId(q.id);
    setEditText(q.question_text);
    setEditPoints(String(q.points));
    setEditTimeSeconds(
      String(
        q.time_limit_seconds && q.time_limit_seconds > 0
          ? q.time_limit_seconds
          : getDefaultSecondsForType(q.type)
      )
    );
    setEditReferenceAnswer(q.reference_answer || "");
    if (q.type === "multiple_choice") {
      const getOpt = (key: string) =>
        (q.options || []).find((o) => o.key.toUpperCase() === key)?.text || "";
      setEditOptA(getOpt("A"));
      setEditOptB(getOpt("B"));
      setEditOptC(getOpt("C"));
      setEditOptD(getOpt("D"));
      setEditCorrect(q.correct_option || "A");
    }
  }

  function cancelEditing() {
    setEditingId(null);
  }

  async function handleSaveEdit(q: Question) {
    if (!editText.trim()) {
      alert("Teks pertanyaan tidak boleh kosong.");
      return;
    }

    const updatedOptions =
      q.type === "multiple_choice"
        ? [
            { key: "A", text: editOptA.trim() },
            { key: "B", text: editOptB.trim() },
            { key: "C", text: editOptC.trim() },
            { key: "D", text: editOptD.trim() },
          ].filter((o) => o.text.length > 0)
        : [];

    if (q.type === "multiple_choice" && updatedOptions.length < 2) {
      alert("Minimal isi 2 pilihan jawaban untuk soal pilihan ganda.");
      return;
    }

    setEditSaving(true);
    const supabase = createClient();

    const parsedEditPoints =
      q.type === "ai_trap_essay"
        ? Number.isNaN(Number(editPoints))
          ? -10
          : Number(editPoints)
        : Math.max(1, Number(editPoints) || 10);

    const { data, error } = await supabase
      .from("questions")
      .update({
        question_text: editText.trim(),
        points: parsedEditPoints,
        time_limit_seconds: Math.max(
          5,
          Number(editTimeSeconds) || getDefaultSecondsForType(q.type)
        ),
        options: updatedOptions,
        correct_option: q.type === "multiple_choice" ? editCorrect : null,
        reference_answer: q.type === "essay" ? editReferenceAnswer.trim() || null : null,
      })
      .eq("id", q.id)
      .select()
      .single();

    setEditSaving(false);
    if (error) {
      alert("Gagal menyimpan perubahan soal: " + error.message);
      return;
    }

    setQuestions((prev) =>
      prev.map((item) => (item.id === q.id ? (data as Question) : item))
    );
    setEditingId(null);
    router.refresh();
  }

  async function handleDelete(id: string) {
    if (!confirm("Hapus soal ini?")) return;
    const supabase = createClient();
    const { error } = await supabase.from("questions").delete().eq("id", id);
    if (error) {
      alert(error.message);
      return;
    }
    setQuestions((prev) => prev.filter((q) => q.id !== id));
    if (editingId === id) setEditingId(null);
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <Link
            href={`/courses/${courseId}`}
            className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-indigo-600 mb-2"
          >
            <ArrowLeft className="w-4 h-4" /> Kembali ke {courseName}
          </Link>
          <h1 className="text-2xl font-bold text-slate-900 flex flex-wrap items-center gap-2">
            Kelola Soal: {assessment.title}
            <span
              className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                isPublished
                  ? "bg-emerald-100 text-emerald-800"
                  : "bg-amber-100 text-amber-800"
              }`}
            >
              {isPublished ? "Ujian Aktif" : "Draft (Tersembunyi)"}
            </span>
          </h1>
          <p className="text-sm text-slate-500">
            Total {questions.length - trapQuestions.length} soal aktif ({mcqQuestions.length} PG,{" "}
            {questions.length - mcqQuestions.length - trapQuestions.length} Essay/Simulasi
            {trapQuestions.length > 0 ? `, + ${trapQuestions.length} Essay Jebakan AI` : ""}) · Skor
            maksimal {totalPoints} poin
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleToggleCamera}
            disabled={togglingCamera}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-semibold cursor-pointer transition ${
              requireCamera
                ? "bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200"
                : "bg-slate-100 hover:bg-slate-200 text-slate-600"
            }`}
            title="Aktifkan / nonaktifkan wajib kamera AI untuk ujian ini"
          >
            {togglingCamera ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : requireCamera ? (
              <Camera className="w-4 h-4" />
            ) : (
              <CameraOff className="w-4 h-4" />
            )}
            {requireCamera ? "Kamera: ON" : "Kamera: OFF"}
          </button>
          <button
            type="button"
            onClick={handleToggleRemoteCheck}
            disabled={togglingRemote}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-semibold cursor-pointer transition ${
              requireRemoteCheck
                ? "bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200"
                : "bg-slate-100 hover:bg-slate-200 text-slate-600"
            }`}
            title="Aktifkan / nonaktifkan cek Remote/CDP & tombol geser verifikasi manusia"
          >
            {togglingRemote ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : requireRemoteCheck ? (
              <ShieldCheck className="w-4 h-4" />
            ) : (
              <ShieldOff className="w-4 h-4" />
            )}
            {requireRemoteCheck ? "Geser CDP: ON" : "Geser CDP: OFF"}
          </button>
          {!isPublished ? (
            <button
              type="button"
              onClick={() => handleTogglePublish(true)}
              disabled={togglingPublish}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-semibold shadow-xs cursor-pointer"
            >
              {togglingPublish ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Play className="w-4 h-4" />
              )}
              Mulai Ujian
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleTogglePublish(false)}
              disabled={togglingPublish}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-60 text-slate-700 text-sm font-semibold cursor-pointer"
            >
              Sembunyikan (Draft)
            </button>
          )}
          <Link
            href={`/courses/${courseId}/assessments/${assessment.id}/take?preview=true`}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-sm font-semibold shadow-xs"
          >
            <Play className="w-4 h-4" />
            Testing Soal (Mode Mahasiswa)
          </Link>
          <Link
            href={`/courses/${courseId}/assessments/${assessment.id}/results`}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-sm font-semibold"
          >
            <History className="w-4 h-4" />
            Histori &amp; Nilai
          </Link>
        </div>
      </div>

      {/* PANEL IMPORT & EXPORT EXCEL SOAL PILIHAN GANDA */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold text-slate-900 flex items-center gap-2">
              <FileSpreadsheet className="w-5 h-5 text-emerald-600" />
              Import &amp; Export Soal Pilihan Ganda (Excel)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Format kolom Excel:{" "}
              <code className="bg-slate-100 px-1.5 py-0.5 rounded text-slate-700">
                No Soal | Pertanyaan | Pilihan A | Pilihan B | Pilihan C | Pilihan D | Pilihan Benar | Nilai
              </code>
            </p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownloadQuestionTemplate}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-semibold cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Download Template Excel
            </button>
            <button
              type="button"
              onClick={handleExportQuestionsExcel}
              disabled={mcqQuestions.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 disabled:opacity-50 text-indigo-700 text-xs font-semibold cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Export Soal PG ({mcqQuestions.length})
            </button>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 border-2 border-dashed border-slate-300 rounded-xl p-4">
          <div className="flex-1">
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleExcelFileChange}
              className="block w-full text-sm text-slate-600 file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-emerald-600 file:text-white hover:file:bg-emerald-700 cursor-pointer"
            />
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <label className="text-xs font-medium text-slate-600">Poin default/soal:</label>
            <input
              type="number"
              min={1}
              max={100}
              value={importPoints}
              onChange={(e) => setImportPoints(e.target.value)}
              className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
            />
          </div>
        </div>

        {parsedMcq.length > 0 && (() => {
          const validCount = parsedMcq.filter((r) => r.errors.length === 0).length;
          const invalidCount = parsedMcq.length - validCount;
          const totalImportNilai = parsedMcq
            .filter((r) => r.errors.length === 0)
            .reduce((s, r) => s + r.poin, 0);
          return (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-slate-800">
                Preview Soal dari Excel ({validCount} valid
                {invalidCount > 0 ? `, ${invalidCount} error` : ""} · Total Nilai: {totalImportNilai} poin)
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setParsedMcq([])}
                  className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleConfirmImportMcq}
                  disabled={importLoading || validCount === 0}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                >
                  {importLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  Import {validCount} Soal Valid
                </button>
              </div>
            </div>

            <div className="max-h-64 overflow-auto border border-slate-200 rounded-xl">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-500 sticky top-0">
                  <tr>
                    <th className="px-3 py-2">No</th>
                    <th className="px-3 py-2">Pertanyaan</th>
                    <th className="px-3 py-2">A</th>
                    <th className="px-3 py-2">B</th>
                    <th className="px-3 py-2">C</th>
                    <th className="px-3 py-2">D</th>
                    <th className="px-3 py-2">Benar</th>
                    <th className="px-3 py-2">Nilai</th>
                    <th className="px-3 py-2">Validasi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {parsedMcq.map((r, i) => (
                    <tr key={i} className={r.errors.length > 0 ? "bg-red-50/70" : ""}>
                      <td className="px-3 py-2 font-mono">{r.noSoal}</td>
                      <td className="px-3 py-2 font-medium text-slate-800 max-w-xs truncate">
                        {r.pertanyaan || "(Kosong)"}
                      </td>
                      <td className="px-3 py-2 text-slate-600">{r.pilihanA}</td>
                      <td className="px-3 py-2 text-slate-600">{r.pilihanB}</td>
                      <td className="px-3 py-2 text-slate-600">{r.pilihanC}</td>
                      <td className="px-3 py-2 text-slate-600">{r.pilihanD}</td>
                      <td className="px-3 py-2 font-bold text-emerald-700">
                        {r.pilihanBenar}
                      </td>
                      <td className="px-3 py-2 font-mono font-bold text-indigo-700">
                        {r.poin}
                      </td>
                      <td className="px-3 py-2">
                        {r.errors.length === 0 ? (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-semibold">
                            Valid
                          </span>
                        ) : (
                          <span className="text-red-700 font-semibold">
                            {r.errors.join("; ")}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          );
        })()}

        {importMsg && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {importMsg}
          </div>
        )}
      </div>

      {/* FORM TAMBAH SOAL MANUAL */}
      <form
        onSubmit={handleAddQuestion}
        className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4"
      >
        <h2 className="font-semibold text-slate-900 flex items-center gap-2">
          <Plus className="w-5 h-5 text-indigo-600" />
          Tambah Soal Manual (Pilihan Ganda / Essay)
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Tipe Soal
            </label>
            <select
              value={type}
              onChange={(e) => {
                const nextType = e.target.value as QuestionType;
                setType(nextType);
                setTimeLimitSeconds(String(getDefaultSecondsForType(nextType)));
                if (nextType === "ai_trap_essay" && Number(points) > 0) {
                  setPoints("-10");
                } else if (nextType !== "ai_trap_essay" && Number(points) <= 0) {
                  setPoints("10");
                }
              }}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
            >
              <option value="multiple_choice">Pilihan Ganda (Nilai Otomatis)</option>
              <option value="essay">Essay / Uraian (Rekomendasi AI + Dosen)</option>
              <option value="cisco_sim">Simulasi Jaringan Cisco (Packet Tracer)</option>
              <option value="diagram_sim">Simulasi Diagram Draw.io (Flowchart / Activity / Use Case / ERD)</option>
              <option value="ai_trap_essay">Essay Tersembunyi — Jebakan Agent AI (Bisa Nilai Negatif)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {type === "ai_trap_essay" ? "Bobot Poin Penalti (Bisa Negatif, mis. -10)" : "Bobot Poin"}
            </label>
            <input
              type="number"
              required
              min={type === "ai_trap_essay" ? -100 : 1}
              max={100}
              value={points}
              onChange={(e) => setPoints(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Waktu Per Soal (detik)
            </label>
            <input
              type="number"
              required
              min={5}
              max={7200}
              value={timeLimitSeconds}
              onChange={(e) => setTimeLimitSeconds(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <p className="text-[11px] text-slate-400 mt-0.5">
              Default assessment: {getDefaultSecondsForType(type)} detik
            </p>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Pertanyaan
          </label>
          <textarea
            required
            rows={3}
            value={questionText}
            onChange={(e) => setQuestionText(e.target.value)}
            placeholder="Tuliskan soal di sini..."
            className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
          />
        </div>

        {type === "multiple_choice" && (
          <div className="space-y-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
            <p className="text-xs font-semibold text-slate-700">
              Opsi Pilihan Ganda &amp; Kunci Jawaban
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {[
                { key: "A", val: optA, set: setOptA, req: true },
                { key: "B", val: optB, set: setOptB, req: true },
                { key: "C", val: optC, set: setOptC, req: false },
                { key: "D", val: optD, set: setOptD, req: false },
              ].map((o) => (
                <div key={o.key} className="flex items-center gap-2">
                  <span className="w-7 h-7 rounded-lg bg-white border border-slate-300 flex items-center justify-center text-xs font-bold text-slate-700 shrink-0">
                    {o.key}
                  </span>
                  <input
                    type="text"
                    required={o.req}
                    value={o.val}
                    onChange={(e) => o.set(e.target.value)}
                    placeholder={`Pilihan ${o.key}${o.req ? " (wajib)" : ""}`}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-sm bg-white"
                  />
                </div>
              ))}
            </div>

            <div className="pt-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Kunci Jawaban Benar (untuk penilaian otomatis)
              </label>
              <select
                value={correctOption}
                onChange={(e) => setCorrectOption(e.target.value)}
                className="px-3.5 py-2 rounded-xl border border-slate-300 text-sm bg-white"
              >
                <option value="A">Pilihan A</option>
                <option value="B">Pilihan B</option>
                <option value="C">Pilihan C</option>
                <option value="D">Pilihan D</option>
              </select>
            </div>
          </div>
        )}

        {type === "essay" && (
          <div className="space-y-1.5 bg-purple-50/70 p-4 rounded-xl border border-purple-200">
            <label className="block text-xs font-semibold text-purple-900">
              Kunci Jawaban Uraian / Jawaban Referensi Dosen
            </label>
            <p className="text-[11px] text-purple-700">
              Jawaban ini digunakan sebagai acuan utama oleh AI untuk menghitung nilai default
              otomatis &amp; menampilkan pembahasan setelah mahasiswa selesai mengerjakan.
            </p>
            <textarea
              rows={4}
              value={referenceAnswer}
              onChange={(e) => setReferenceAnswer(e.target.value)}
              placeholder="Tuliskan poin-poin atau jawaban uraian yang benar menurut dosen..."
              className="w-full px-3.5 py-2 rounded-xl border border-purple-300 text-sm bg-white"
            />
          </div>
        )}

        {type === "ai_trap_essay" && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900 space-y-1">
            <p className="font-bold">
              Mode Soal Essay Tersembunyi — Jebakan Agent AI (Nilai Negatif)
            </p>
            <p>
              Soal ini <strong>tidak ditampilkan di layar mahasiswa</strong> (tidak muncul pada
              daftar nomor soal dan tidak perlu tombol Next), tetapi tetap dapat dibaca &amp;
              langsung dijawab oleh Agent AI melalui DOM/Accessibility Tree. Jika diisi oleh Agent
              AI, jawaban akan tersimpan ke laporan Dosen dan nilai otomatis dikenai bobot poin
              negatif di atas (mis. <strong>{points || -10} poin</strong>).
            </p>
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={loading}
            className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            Simpan Soal
          </button>
        </div>
      </form>

      {/* DAFTAR SOAL + FITUR EDIT INLINE */}
      <div className="space-y-3">
        {questions.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
            Belum ada soal. Tambahkan soal manual atau import dari Excel di atas.
          </div>
        ) : (
          questions.map((q, index) => {
            const isEditing = editingId === q.id;

            return (
              <div
                key={q.id}
                className={`bg-white rounded-2xl border p-5 shadow-xs space-y-3 ${
                  isEditing ? "border-indigo-400 ring-2 ring-indigo-100" : "border-slate-200"
                }`}
              >
                {isEditing ? (
                  /* MODE EDIT SOAL (PG MAUPUN ESSAY) */
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-indigo-700 uppercase">
                        Edit Soal #{index + 1} (
                        {q.type === "multiple_choice"
                          ? "Pilihan Ganda"
                          : q.type === "cisco_sim"
                          ? "Simulasi Cisco"
                          : q.type === "diagram_sim"
                          ? "Simulasi Draw.io"
                          : q.type === "ai_trap_essay"
                          ? "Essay Jebakan AI (Tersembunyi)"
                          : "Essay"}
                        )
                      </span>
                      <div className="flex flex-wrap items-center gap-3">
                        <div className="flex items-center gap-1.5">
                          <label className="text-xs text-slate-600">Poin:</label>
                          <input
                            type="number"
                            min={q.type === "ai_trap_essay" ? -100 : 1}
                            max={100}
                            value={editPoints}
                            onChange={(e) => setEditPoints(e.target.value)}
                            className="w-20 px-2.5 py-1 rounded-lg border border-slate-300 text-xs"
                          />
                        </div>
                        <div className="flex items-center gap-1.5">
                          <label className="text-xs text-slate-600">Waktu (dtk):</label>
                          <input
                            type="number"
                            min={5}
                            max={7200}
                            value={editTimeSeconds}
                            onChange={(e) => setEditTimeSeconds(e.target.value)}
                            className="w-24 px-2.5 py-1 rounded-lg border border-slate-300 text-xs"
                          />
                        </div>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Pertanyaan
                      </label>
                      <textarea
                        rows={3}
                        value={editText}
                        onChange={(e) => setEditText(e.target.value)}
                        className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                      />
                    </div>

                    {q.type === "multiple_choice" && (
                      <div className="space-y-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          {[
                            { key: "A", val: editOptA, set: setEditOptA },
                            { key: "B", val: editOptB, set: setEditOptB },
                            { key: "C", val: editOptC, set: setEditOptC },
                            { key: "D", val: editOptD, set: setEditOptD },
                          ].map((o) => (
                            <div key={o.key} className="flex items-center gap-2">
                              <span className="w-7 h-7 rounded-lg bg-white border border-slate-300 flex items-center justify-center text-xs font-bold text-slate-700 shrink-0">
                                {o.key}
                              </span>
                              <input
                                type="text"
                                value={o.val}
                                onChange={(e) => o.set(e.target.value)}
                                placeholder={`Pilihan ${o.key}`}
                                className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-sm bg-white"
                              />
                            </div>
                          ))}
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Pilihan Benar
                          </label>
                          <select
                            value={editCorrect}
                            onChange={(e) => setEditCorrect(e.target.value)}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm bg-white"
                          >
                            <option value="A">Pilihan A</option>
                            <option value="B">Pilihan B</option>
                            <option value="C">Pilihan C</option>
                            <option value="D">Pilihan D</option>
                          </select>
                        </div>
                      </div>
                    )}

                    {q.type === "essay" && (
                      <div className="space-y-1.5 bg-purple-50/70 p-3.5 rounded-xl border border-purple-200">
                        <label className="block text-xs font-semibold text-purple-900">
                          Kunci Jawaban Uraian / Jawaban Referensi Dosen
                        </label>
                        <textarea
                          rows={4}
                          value={editReferenceAnswer}
                          onChange={(e) => setEditReferenceAnswer(e.target.value)}
                          placeholder="Tuliskan jawaban uraian referensi dosen..."
                          className="w-full px-3 py-2 rounded-xl border border-purple-300 text-sm bg-white"
                        />
                      </div>
                    )}

                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={cancelEditing}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" /> Batal
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSaveEdit(q)}
                        disabled={editSaving}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                      >
                        {editSaving ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Save className="w-3.5 h-3.5" />
                        )}
                        Simpan Perubahan
                      </button>
                    </div>
                  </div>
                ) : (
                  /* MODE TAMPIL SOAL */
                  <>
                    <div className="flex items-start justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-xs font-bold">
                            Soal #{index + 1}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium ${
                              q.type === "multiple_choice"
                                ? "bg-indigo-50 text-indigo-700"
                                : q.type === "ai_trap_essay"
                                ? "bg-red-100 text-red-800 font-bold"
                                : "bg-purple-50 text-purple-700"
                            }`}
                          >
                            {q.type === "multiple_choice" ? (
                              <>
                                <ListChecks className="w-3 h-3" /> Pilihan Ganda
                              </>
                            ) : q.type === "cisco_sim" ? (
                              <>Simulasi Cisco</>
                            ) : q.type === "diagram_sim" ? (
                              <>Simulasi Draw.io</>
                            ) : q.type === "ai_trap_essay" ? (
                              <>🤖 Essay Jebakan AI (Tersembunyi)</>
                            ) : (
                              <>
                                <AlignLeft className="w-3 h-3" /> Essay
                              </>
                            )}
                          </span>
                          <span
                            className={`text-xs font-semibold ${
                              q.points < 0 ? "text-red-700 font-bold" : "text-emerald-700"
                            }`}
                          >
                            {q.points} poin
                          </span>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 text-xs font-semibold">
                            <Clock className="w-3 h-3" />
                            {q.time_limit_seconds && q.time_limit_seconds > 0
                              ? q.time_limit_seconds
                              : getDefaultSecondsForType(q.type)}{" "}
                            dtk
                          </span>
                        </div>
                        <p className="text-sm font-medium text-slate-900 whitespace-pre-wrap pt-1">
                          {q.question_text}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => startEditing(q)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 cursor-pointer"
                          title="Edit soal"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(q.id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                          title="Hapus soal"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {q.type === "multiple_choice" && Array.isArray(q.options) && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                        {q.options.map((opt) => {
                          const isCorrect = opt.key === q.correct_option;
                          return (
                            <div
                              key={opt.key}
                              className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs border ${
                                isCorrect
                                  ? "bg-emerald-50 border-emerald-300 text-emerald-900 font-semibold"
                                  : "bg-slate-50 border-slate-200 text-slate-700"
                              }`}
                            >
                              <span className="font-bold">{opt.key}.</span>
                              <span className="flex-1">{opt.text}</span>
                              {isCorrect && (
                                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                    {q.type === "essay" && q.reference_answer && (
                      <div className="p-3 rounded-xl bg-purple-50/70 border border-purple-200 text-xs text-purple-950 space-y-1">
                        <p className="font-bold text-purple-900">
                          Kunci Jawaban Uraian Dosen (Acuan AI):
                        </p>
                        <p className="whitespace-pre-wrap text-slate-700">
                          {q.reference_answer}
                        </p>
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
