"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import type {
  Assessment,
  AssignmentSubmission,
  Question,
  QuizAnswer,
  QuizAttempt,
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
} from "lucide-react";

interface Props {
  courseId: string;
  courseName: string;
  assessment: Assessment;
  initialAttempts: QuizAttempt[];
  questions: Question[];
  initialAnswers: QuizAnswer[];
  initialSubmissions: AssignmentSubmission[];
}

export default function AssessmentResultsClient({
  courseId,
  courseName,
  assessment,
  initialAttempts,
  questions,
  initialAnswers,
  initialSubmissions,
}: Props) {
  const router = useRouter();
  const [attempts, setAttempts] = useState<QuizAttempt[]>(initialAttempts);
  const [answers, setAnswers] = useState<QuizAnswer[]>(initialAnswers);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showTestAttempts, setShowTestAttempts] = useState<boolean>(true);
  const [essayScores, setEssayScores] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  // State Penugasan
  const [submissions, setSubmissions] =
    useState<AssignmentSubmission[]>(initialSubmissions);
  const [subGrades, setSubGrades] = useState<Record<string, { grade: string; feedback: string }>>(
    () => {
      const init: Record<string, { grade: string; feedback: string }> = {};
      initialSubmissions.forEach((s) => {
        init[s.id] = {
          grade: s.grade !== null ? String(s.grade) : "",
          feedback: s.feedback || "",
        };
      });
      return init;
    }
  );

  async function handleSaveEssayGrades(attempt: QuizAttempt) {
    setSavingId(attempt.id);
    const supabase = createClient();

    const attemptAnswers = answers.filter((a) => a.attempt_id === attempt.id);
    let manualScore = 0;

    for (const q of questions) {
      if (q.type !== "essay") continue;
      const ans = attemptAnswers.find((a) => a.question_id === q.id);
      if (!ans) continue;

      const key = `${attempt.id}_${q.id}`;
      const raw = essayScores[key] ?? String(ans.points_awarded ?? 0);
      const pts = Math.max(0, Math.min(q.points, Number(raw) || 0));
      manualScore += pts;

      await supabase
        .from("quiz_answers")
        .update({ points_awarded: pts })
        .eq("id", ans.id);
    }

    const totalScore = Number(attempt.auto_score) + manualScore;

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
            ? `Histori Pengerjaan & Deteksi Aktivitas: ${assessment.title}`
            : `Pengumpulan Penugasan: ${assessment.title}`}
        </h1>
        <p className="text-sm text-slate-500">
          {assessment.type === "quiz"
            ? "Pantau nilai Pilihan Ganda otomatis, koreksi Essay, dan lihat riwayat perpindahan tab mahasiswa."
            : "Unduh file penugasan mahasiswa serta berikan nilai dan catatan evaluasi."}
        </p>
      </div>

      {/* MODE QUIZ: HISTORI PENGERJAAN & ANTI-CHEAT */}
      {assessment.type === "quiz" ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-sm font-medium text-slate-700">
              Total Percobaan: <span className="font-bold">{visibleAttempts.length}</span>
            </p>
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
                          {at.is_test_attempt && (
                            <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-semibold">
                              Testing Dosen
                            </span>
                          )}
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                              at.status === "submitted"
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-blue-50 text-blue-700"
                            }`}
                          >
                            {at.status === "submitted" ? "Selesai" : "Sedang Mengerjakan"}
                          </span>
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

                      <div className="flex flex-wrap items-center gap-3">
                        {/* Badge Deteksi Pindah Halaman */}
                        <div
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border ${
                            at.tab_switch_count > 0
                              ? "bg-red-50 border-red-200 text-red-700"
                              : "bg-emerald-50 border-emerald-200 text-emerald-700"
                          }`}
                        >
                          {at.tab_switch_count > 0 ? (
                            <>
                              <AlertTriangle className="w-4 h-4" />
                              Meninggalkan Halaman: {at.tab_switch_count}x
                            </>
                          ) : (
                            <>
                              <ShieldCheck className="w-4 h-4" />
                              Aman (0x pindah tab)
                            </>
                          )}
                        </div>

                        {/* Skor */}
                        <div className="px-3.5 py-1.5 rounded-xl bg-indigo-50 text-indigo-800 text-xs font-bold">
                          Skor: {at.total_score} / {at.max_score}
                        </div>

                        <button
                          onClick={() => setExpandedId(isExpanded ? null : at.id)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
                        >
                          Detail &amp; Koreksi
                          {isExpanded ? (
                            <ChevronUp className="w-4 h-4" />
                          ) : (
                            <ChevronDown className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Panel Detail: Log Anti-Cheat & Jawaban */}
                    {isExpanded && (
                      <div className="border-t border-slate-200 bg-slate-50/70 p-5 space-y-6">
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
                                  log.event === "tab_hidden" || log.event === "window_blur";
                                return (
                                  <div
                                    key={i}
                                    className={`px-4 py-2.5 text-xs flex items-center justify-between gap-4 ${
                                      isViolation ? "bg-red-50/70 text-red-800" : "text-slate-700"
                                    }`}
                                  >
                                    <div>
                                      <span className="font-semibold">
                                        {log.event === "tab_hidden"
                                          ? "⚠️ Pindah Tab / Minimize"
                                          : log.event === "window_blur"
                                          ? "⚠️ Keluar Jendela Browser"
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
                                );
                              })}
                            </div>
                          )}
                        </div>

                        {/* Jawaban Mahasiswa & Penilaian Essay */}
                        <div className="space-y-3">
                          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                            Detail Jawaban (PG Otomatis: {at.auto_score} | Essay: {at.manual_score})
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
                                ) : (
                                  <div className="space-y-2">
                                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800 whitespace-pre-wrap">
                                      {ans?.essay_answer || "(Tidak dijawab)"}
                                    </div>
                                    <div className="flex items-center gap-2">
                                      <label className="text-xs font-medium text-slate-600">
                                        Nilai Essay (0–{q.points}):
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
                                )}
                              </div>
                            );
                          })}

                          {questions.some((q) => q.type === "essay") && (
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
      ) : (
        /* MODE ASSIGNMENT: DAFTAR PENGUMPULAN FILE MAHASISWA */
        <div className="space-y-3">
          {submissions.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
              Belum ada mahasiswa yang mengupload penugasan ini.
            </div>
          ) : (
            submissions.map((sub) => {
              const st = Array.isArray(sub.student) ? sub.student[0] : sub.student;
              const edit = subGrades[sub.id] || { grade: "", feedback: "" };
              return (
                <div
                  key={sub.id}
                  className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-bold text-slate-900">
                          {st?.full_name || "Mahasiswa"}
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

                    <a
                      href={sub.file_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Unduh {sub.file_name}
                    </a>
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
            })
          )}
        </div>
      )}
    </div>
  );
}
