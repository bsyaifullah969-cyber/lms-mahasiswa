"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import type {
  ActivityLogEntry,
  Assessment,
  Profile,
  Question,
  QuizAttempt,
} from "@/types/database";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  EyeOff,
  Loader2,
  Maximize2,
  Send,
  ShieldAlert,
} from "lucide-react";

interface Props {
  courseId: string;
  profile: Profile;
  assessment: Assessment;
  questions: Question[];
  isTestMode: boolean;
  existingAttempt: QuizAttempt | null;
}

export default function QuizTakerClient({
  courseId,
  profile,
  assessment,
  questions,
  isTestMode,
  existingAttempt,
}: Props) {
  const [attemptId, setAttemptId] = useState<string | null>(existingAttempt?.id || null);
  const [started, setStarted] = useState<boolean>(!!existingAttempt);
  const [submitted, setSubmitted] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [starting, setStarting] = useState<boolean>(false);

  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [tabSwitchCount, setTabSwitchCount] = useState<number>(
    existingAttempt?.tab_switch_count || 0
  );
  const [totalAwaySeconds, setTotalAwaySeconds] = useState<number>(
    existingAttempt?.total_away_seconds || 0
  );
  const [activityLogs, setActivityLogs] = useState<ActivityLogEntry[]>(
    existingAttempt?.activity_logs || []
  );
  const [warningBanner, setWarningBanner] = useState<string | null>(null);
  const [pasteAlert, setPasteAlert] = useState<string | null>(null);
  const [splitScreenBlocked, setSplitScreenBlocked] = useState<boolean>(false);
  const [blockReason, setBlockReason] = useState<string>("");

  const [resultSummary, setResultSummary] = useState<{
    autoScore: number;
    maxScore: number;
    hasEssay: boolean;
  } | null>(null);

  // Timer
  const durationSec = (assessment.duration_minutes || 60) * 60;
  const [secondsLeft, setSecondsLeft] = useState<number>(durationSec);

  // Ref untuk melacak kapan user meninggalkan tab / split-screen
  const leftAtRef = useRef<number | null>(null);
  const logsRef = useRef<ActivityLogEntry[]>(activityLogs);
  const switchCountRef = useRef<number>(tabSwitchCount);
  const awaySecondsRef = useRef<number>(totalAwaySeconds);
  const attemptIdRef = useRef<string | null>(attemptId);

  useEffect(() => {
    logsRef.current = activityLogs;
  }, [activityLogs]);

  useEffect(() => {
    switchCountRef.current = tabSwitchCount;
  }, [tabSwitchCount]);

  useEffect(() => {
    awaySecondsRef.current = totalAwaySeconds;
  }, [totalAwaySeconds]);

  useEffect(() => {
    attemptIdRef.current = attemptId;
  }, [attemptId]);

  const syncLogsToDb = useCallback(
    async (newCount: number, newAwaySecs: number, newLogs: ActivityLogEntry[]) => {
      if (!attemptIdRef.current) return;
      const supabase = createClient();
      await supabase
        .from("quiz_attempts")
        .update({
          tab_switch_count: newCount,
          total_away_seconds: newAwaySecs,
          activity_logs: newLogs,
        })
        .eq("id", attemptIdRef.current);
    },
    []
  );

  const recordViolationStart = useCallback(
    (
      eventType: "tab_hidden" | "window_blur" | "split_screen" | "fullscreen_exit",
      detail: string
    ) => {
      if (leftAtRef.current !== null) return;
      leftAtRef.current = Date.now();

      const nextCount = switchCountRef.current + 1;
      const entry: ActivityLogEntry = {
        event: eventType,
        timestamp: new Date().toISOString(),
        detail,
      };
      const nextLogs = [...logsRef.current, entry];

      switchCountRef.current = nextCount;
      logsRef.current = nextLogs;
      setTabSwitchCount(nextCount);
      setActivityLogs(nextLogs);
      setWarningBanner(
        `Peringatan! ${detail} (${nextCount}x). Setiap detik pelanggaran mengurangi nilai 5 poin (setelah di-approve dosen).`
      );
      syncLogsToDb(nextCount, awaySecondsRef.current, nextLogs);
    },
    [syncLogsToDb]
  );

  const recordViolationEnd = useCallback(() => {
    if (leftAtRef.current === null) return;
    const awaySeconds = Math.max(1, Math.round((Date.now() - leftAtRef.current) / 1000));
    leftAtRef.current = null;

    const nextTotalAway = awaySecondsRef.current + awaySeconds;
    awaySecondsRef.current = nextTotalAway;
    setTotalAwaySeconds(nextTotalAway);

    const entry: ActivityLogEntry = {
      event: "tab_returned",
      timestamp: new Date().toISOString(),
      away_seconds: awaySeconds,
      detail: `Kembali normal ke layar penuh setelah ${awaySeconds} detik (total: ${nextTotalAway} detik)`,
    };
    const nextLogs = [...logsRef.current, entry];
    logsRef.current = nextLogs;
    setActivityLogs(nextLogs);
    syncLogsToDb(switchCountRef.current, nextTotalAway, nextLogs);
  }, [syncLogsToDb]);

  // Helper cek Split-Screen / Dual Window & Fullscreen (Desktop)
  const checkScreenIntegrity = useCallback(() => {
    if (typeof window === "undefined") return;
    const isDesktop = window.screen.availWidth >= 900;
    if (!isDesktop) {
      setSplitScreenBlocked(false);
      return;
    }

    const isNarrowWindow =
      window.outerWidth < window.screen.availWidth * 0.85 ||
      window.innerWidth < window.screen.availWidth * 0.8;
    const isFullscreenSupported = !!document.fullscreenEnabled;
    const isNotFullscreen = isFullscreenSupported && !document.fullscreenElement;

    if (isNarrowWindow) {
      setSplitScreenBlocked(true);
      setBlockReason(
        "Terdeteksi mode Split-Screen / Dual Window (layar kiri-kanan)! Tutup jendela samping dan masuk ke Mode Layar Penuh untuk melanjutkan pengerjaan."
      );
      recordViolationStart(
        "split_screen",
        `Split-screen / dual window terdeteksi (lebar jendela ${window.innerWidth}px dari layar ${window.screen.availWidth}px)`
      );
    } else if (isNotFullscreen) {
      setSplitScreenBlocked(true);
      setBlockReason(
        "Anda keluar dari Mode Layar Penuh (Fullscreen). Klik tombol di bawah untuk kembali ke Layar Penuh agar dapat melanjutkan soal."
      );
      recordViolationStart(
        "fullscreen_exit",
        "Keluar dari Mode Layar Penuh (Fullscreen)"
      );
    } else {
      setSplitScreenBlocked(false);
      if (!document.hidden && document.hasFocus()) {
        recordViolationEnd();
      }
    }
  }, [recordViolationEnd, recordViolationStart]);

  async function enterFullscreen() {
    try {
      if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // Abaikan jika browser memblokir
    }
    setTimeout(() => {
      checkScreenIntegrity();
    }, 250);
  }

  // DETEKSI MENINGGALKAN HALAMAN + ANTI SPLIT-SCREEN / DUAL-WINDOW
  useEffect(() => {
    if (!started || submitted) return;

    function handleVisibilityChange() {
      if (document.hidden) {
        recordViolationStart("tab_hidden", "Berpindah tab atau meminimalkan browser");
      } else {
        checkScreenIntegrity();
      }
    }

    function handleWindowBlur() {
      recordViolationStart(
        "window_blur",
        "Fokus jendela berpindah ke jendela/aplikasi lain"
      );
    }

    function handleWindowFocus() {
      checkScreenIntegrity();
    }

    function handleResizeOrFullscreen() {
      checkScreenIntegrity();
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("blur", handleWindowBlur);
    window.addEventListener("focus", handleWindowFocus);
    window.addEventListener("resize", handleResizeOrFullscreen);
    document.addEventListener("fullscreenchange", handleResizeOrFullscreen);

    // Cek berkala setiap 2 detik untuk mencegah dual-window/split-screen
    const screenInterval = setInterval(checkScreenIntegrity, 2000);
    // Cek langsung saat pertama kali mulai
    const initTimer = setTimeout(checkScreenIntegrity, 600);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("blur", handleWindowBlur);
      window.removeEventListener("focus", handleWindowFocus);
      window.removeEventListener("resize", handleResizeOrFullscreen);
      document.removeEventListener("fullscreenchange", handleResizeOrFullscreen);
      clearInterval(screenInterval);
      clearTimeout(initTimer);
    };
  }, [started, submitted, checkScreenIntegrity, recordViolationStart]);

  // Catat percobaan Paste / Drop yang diblokir pada jawaban Essay
  function handleBlockedPaste(questionNumber: number) {
    setPasteAlert(
      `Paste / tempel teks dinonaktifkan pada Soal #${questionNumber}! Silakan ketik jawaban uraian Anda secara langsung.`
    );
    const entry: ActivityLogEntry = {
      event: "paste_blocked",
      timestamp: new Date().toISOString(),
      detail: `Percobaan paste/drop teks diblokir pada Soal #${questionNumber}`,
    };
    const nextLogs = [...logsRef.current, entry];
    logsRef.current = nextLogs;
    setActivityLogs(nextLogs);
    syncLogsToDb(switchCountRef.current, awaySecondsRef.current, nextLogs);
  }

  // Mulai mengerjakan soal -> masuk fullscreen & buat record di quiz_attempts
  async function handleStartQuiz() {
    setStarting(true);

    // Wajib masuk Mode Layar Penuh pada desktop
    try {
      if (
        window.screen.availWidth >= 900 &&
        document.documentElement.requestFullscreen &&
        !document.fullscreenElement
      ) {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // Akan ditangani oleh overlay checkScreenIntegrity
    }

    const supabase = createClient();
    const maxScore = questions.reduce((sum, q) => sum + q.points, 0);
    const initialLog: ActivityLogEntry[] = [
      {
        event: "quiz_started",
        timestamp: new Date().toISOString(),
        detail: isTestMode ? "Dosen memulai testing soal" : "Mahasiswa memulai pengerjaan",
      },
    ];

    const { data, error } = await supabase
      .from("quiz_attempts")
      .insert({
        assessment_id: assessment.id,
        student_id: profile.id,
        status: "in_progress",
        max_score: maxScore,
        is_test_attempt: isTestMode,
        activity_logs: initialLog,
      })
      .select()
      .single();

    setStarting(false);
    if (error || !data) {
      alert("Gagal memulai pengerjaan: " + error?.message);
      return;
    }

    setAttemptId(data.id);
    attemptIdRef.current = data.id;
    setActivityLogs(initialLog);
    logsRef.current = initialLog;
    setStarted(true);
  }

  // Submit jawaban + Auto-grading Pilihan Ganda
  const handleSubmitQuiz = useCallback(async () => {
    if (!attemptIdRef.current || submitting || submitted) return;
    setSubmitting(true);

    // Jika sedang dalam status pelanggaran saat submit, tutup perhitungannya dulu
    if (leftAtRef.current !== null) {
      const extraSecs = Math.max(1, Math.round((Date.now() - leftAtRef.current) / 1000));
      awaySecondsRef.current += extraSecs;
      leftAtRef.current = null;
    }

    const supabase = createClient();
    let autoScore = 0;
    let hasEssay = false;
    const maxScore = questions.reduce((sum, q) => sum + q.points, 0);

    const answerRows = questions.map((q) => {
      const val = answers[q.id] || "";
      if (q.type === "multiple_choice") {
        const isCorrect = !!val && val === q.correct_option;
        const pts = isCorrect ? q.points : 0;
        autoScore += pts;
        return {
          attempt_id: attemptIdRef.current!,
          question_id: q.id,
          selected_option: val || null,
          essay_answer: null,
          is_correct: isCorrect,
          points_awarded: pts,
        };
      } else {
        hasEssay = true;
        return {
          attempt_id: attemptIdRef.current!,
          question_id: q.id,
          selected_option: null,
          essay_answer: val || null,
          is_correct: null,
          points_awarded: 0,
        };
      }
    });

    if (answerRows.length > 0) {
      const { error: ansErr } = await supabase
        .from("quiz_answers")
        .upsert(answerRows, { onConflict: "attempt_id,question_id" });
      if (ansErr) {
        alert("Gagal menyimpan jawaban: " + ansErr.message);
        setSubmitting(false);
        return;
      }
    }

    const finalLogs: ActivityLogEntry[] = [
      ...logsRef.current,
      {
        event: "quiz_submitted",
        timestamp: new Date().toISOString(),
        detail: `Selesai dikumpulkan. Total pelanggaran: ${switchCountRef.current}x (${awaySecondsRef.current} detik)`,
      },
    ];

    const { error: updErr } = await supabase
      .from("quiz_attempts")
      .update({
        status: "submitted",
        submitted_at: new Date().toISOString(),
        auto_score: autoScore,
        total_score: autoScore,
        max_score: maxScore,
        tab_switch_count: switchCountRef.current,
        total_away_seconds: awaySecondsRef.current,
        penalty_points: awaySecondsRef.current * 5,
        penalty_approved: false,
        activity_logs: finalLogs,
      })
      .eq("id", attemptIdRef.current);

    setSubmitting(false);
    if (updErr) {
      alert("Gagal menyelesaikan kuis: " + updErr.message);
      return;
    }

    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }

    setTotalAwaySeconds(awaySecondsRef.current);
    setSubmitted(true);
    setResultSummary({ autoScore, maxScore, hasEssay });
  }, [answers, questions, submitted, submitting]);

  // Countdown Timer
  useEffect(() => {
    if (!started || submitted) return;
    const interval = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          handleSubmitQuiz();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [started, submitted, handleSubmitQuiz]);

  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;

  if (questions.length === 0) {
    return (
      <div className="max-w-2xl mx-auto bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-4">
        <p className="font-semibold text-slate-800">
          Belum ada soal yang diinputkan untuk asesmen ini.
        </p>
        <Link
          href={`/courses/${courseId}`}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-semibold"
        >
          <ArrowLeft className="w-4 h-4" /> Kembali ke Matakuliah
        </Link>
      </div>
    );
  }

  // Tampilan Setelah Submit
  if (submitted && resultSummary) {
    return (
      <div className="max-w-2xl mx-auto bg-white rounded-2xl border border-slate-200 p-8 shadow-xs space-y-6 text-center">
        <div className="w-16 h-16 rounded-2xl bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
          <CheckCircle2 className="w-9 h-9" />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            {isTestMode ? "Testing Soal Selesai!" : "Jawaban Berhasil Dikumpulkan!"}
          </h1>
          <p className="text-sm text-slate-500 mt-1">{assessment.title}</p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-left">
          <div className="p-4 rounded-xl bg-indigo-50 border border-indigo-100">
            <p className="text-xs font-medium text-indigo-700">Nilai Pilihan Ganda (Otomatis)</p>
            <p className="text-3xl font-bold text-indigo-900 mt-1">
              {resultSummary.autoScore}{" "}
              <span className="text-sm font-normal text-indigo-600">
                / {resultSummary.maxScore}
              </span>
            </p>
            {resultSummary.hasEssay && (
              <p className="text-xs text-indigo-700 mt-1">
                * Nilai soal Essay akan ditambahkan setelah dikoreksi dosen.
              </p>
            )}
          </div>

          <div
            className={`p-4 rounded-xl border ${
              tabSwitchCount > 0
                ? "bg-red-50 border-red-200"
                : "bg-emerald-50 border-emerald-200"
            }`}
          >
            <p
              className={`text-xs font-medium ${
                tabSwitchCount > 0 ? "text-red-700" : "text-emerald-700"
              }`}
            >
              Deteksi Pelanggaran (Tab / Split-Screen)
            </p>
            <p
              className={`text-3xl font-bold mt-1 ${
                tabSwitchCount > 0 ? "text-red-900" : "text-emerald-900"
              }`}
            >
              {tabSwitchCount}x{" "}
              <span className="text-sm font-normal">({totalAwaySeconds} detik)</span>
            </p>
            <p className="text-xs text-slate-600 mt-1">
              {totalAwaySeconds > 0
                ? `Estimasi penalti: -${totalAwaySeconds * 5} poin (menunggu approval dosen).`
                : "Tidak ada pelanggaran perpindahan halaman / split-screen."}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <Link
            href={`/courses/${courseId}`}
            className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold"
          >
            Kembali ke Matakuliah
          </Link>
          {isTestMode && (
            <Link
              href={`/courses/${courseId}/assessments/${assessment.id}/results`}
              className="px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-sm font-semibold"
            >
              Lihat di Histori Pengerjaan
            </Link>
          )}
        </div>
      </div>
    );
  }

  // Tampilan Pra-Mulai (Instruksi & Persetujuan Anti-Cheat Fullscreen)
  if (!started) {
    return (
      <div className="max-w-2xl mx-auto space-y-4">
        <Link
          href={`/courses/${courseId}`}
          className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-indigo-600"
        >
          <ArrowLeft className="w-4 h-4" /> Kembali ke Matakuliah
        </Link>

        {isTestMode && (
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-sm flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Mode Testing Dosen (Simulasi Role Mahasiswa)</p>
              <p className="text-xs mt-0.5">
                Anda sedang menguji soal yang telah dibuat. Mode Layar Penuh, anti split-screen,
                blokir paste essay, dan nilai otomatis PG akan aktif persis seperti mahasiswa.
              </p>
            </div>
          </div>
        )}

        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-5">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">{assessment.title}</h1>
            {assessment.description && (
              <p className="text-sm text-slate-600 mt-1">{assessment.description}</p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <p className="text-xs text-slate-500">Jumlah Soal</p>
              <p className="font-bold text-slate-900">{questions.length} Soal</p>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <p className="text-xs text-slate-500">Durasi</p>
              <p className="font-bold text-slate-900">
                {assessment.duration_minutes || 60} Menit
              </p>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs space-y-1.5">
            <p className="font-bold flex items-center gap-1.5 text-sm">
              <ShieldAlert className="w-4 h-4" /> Peraturan &amp; Pengawasan Ujian Aktif
            </p>
            <ul className="list-disc pl-4 space-y-1">
              <li>
                Ujian wajib dikerjakan dalam <strong>Mode Layar Penuh (Fullscreen)</strong>.
                Penggunaan <strong>Split-Screen / Dual Window (kiri-kanan)</strong> akan
                otomatis memblokir soal dan dicatat sebagai pelanggaran.
              </li>
              <li>
                Setiap detik meninggalkan halaman / keluar layar penuh akan mengurangi nilai{" "}
                <strong>5 poin/detik</strong> (setelah di-approve dosen).
              </li>
              <li>
                Fitur <strong>Copy-Paste / Drag-Drop dinonaktifkan</strong> pada lembar jawaban
                uraian (Essay), dan jawaban uraian akan melalui pemeriksaan <strong>Deteksi AI</strong>.
              </li>
            </ul>
          </div>

          <button
            onClick={handleStartQuiz}
            disabled={starting}
            className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
          >
            {starting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Maximize2 className="w-4 h-4" />
            )}
            Masuk Layar Penuh &amp; Mulai Mengerjakan
          </button>
        </div>
      </div>
    );
  }

  // Tampilan Pengerjaan Soal Aktif
  return (
    <div className="max-w-3xl mx-auto space-y-5 relative">
      {/* OVERLAY PEMBLOKIR SPLIT-SCREEN / KELUAR FULLSCREEN */}
      {splitScreenBlocked && (
        <div className="fixed inset-0 z-50 bg-slate-950/95 backdrop-blur-md flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white rounded-2xl p-6 text-center space-y-4 shadow-2xl border-2 border-red-500">
            <div className="w-14 h-14 rounded-2xl bg-red-100 text-red-600 flex items-center justify-center mx-auto">
              <ShieldAlert className="w-8 h-8" />
            </div>
            <h2 className="text-xl font-bold text-red-700">
              Pengerjaan Soal Diblokir Sementara!
            </h2>
            <p className="text-sm text-slate-700">{blockReason}</p>
            <p className="text-xs font-semibold text-red-600 bg-red-50 p-2.5 rounded-xl border border-red-200">
              Pelanggaran tercatat: {tabSwitchCount}x · Penalti 5 poin/detik sedang berjalan
              hingga Anda kembali ke Mode Layar Penuh.
            </p>
            <button
              type="button"
              onClick={enterFullscreen}
              className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Maximize2 className="w-4 h-4" />
              Kembali ke Mode Layar Penuh
            </button>
          </div>
        </div>
      )}

      {/* Sticky Header Timer & Status Anti-Cheat */}
      <div className="sticky top-2 z-20 bg-white/95 backdrop-blur rounded-2xl border border-slate-200 px-5 py-3.5 shadow-md flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-bold text-slate-900 text-sm">{assessment.title}</p>
          {isTestMode && (
            <span className="text-[11px] font-semibold text-amber-700 bg-amber-100 px-2 py-0.5 rounded-full">
              Mode Testing Dosen
            </span>
          )}
        </div>

        <div className="flex items-center gap-3">
          <div
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold ${
              tabSwitchCount > 0
                ? "bg-red-100 text-red-700"
                : "bg-emerald-50 text-emerald-700"
            }`}
          >
            <EyeOff className="w-3.5 h-3.5" />
            Pelanggaran: {tabSwitchCount}x ({totalAwaySeconds} dtk)
          </div>

          <div
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold font-mono ${
              secondsLeft < 300
                ? "bg-red-600 text-white"
                : "bg-indigo-50 text-indigo-700"
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            {String(mins).padStart(2, "0")}:{String(secs).padStart(2, "0")}
          </div>
        </div>
      </div>

      {warningBanner && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-300 text-red-800 text-sm flex items-start gap-2.5">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          <span>{warningBanner}</span>
        </div>
      )}

      {pasteAlert && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-semibold flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0 text-amber-600" />
            {pasteAlert}
          </span>
          <button
            type="button"
            onClick={() => setPasteAlert(null)}
            className="text-amber-700 underline cursor-pointer shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Daftar Soal */}
      <div className="space-y-4 select-none">
        {questions.map((q, idx) => (
          <div
            key={q.id}
            className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4"
          >
            <div className="flex items-center justify-between">
              <span className="px-2.5 py-0.5 rounded-lg bg-indigo-50 text-indigo-700 text-xs font-bold">
                Soal {idx + 1} dari {questions.length}
              </span>
              <span className="text-xs text-slate-500">
                {q.type === "multiple_choice" ? "Pilihan Ganda" : "Essay (Uraian)"} · {q.points}{" "}
                poin
              </span>
            </div>

            <p className="text-slate-900 font-medium whitespace-pre-wrap">
              {q.question_text}
            </p>

            {q.type === "multiple_choice" ? (
              <div className="space-y-2">
                {(q.options || []).map((opt) => {
                  const selected = answers[q.id] === opt.key;
                  return (
                    <label
                      key={opt.key}
                      className={`flex items-center gap-3 p-3.5 rounded-xl border cursor-pointer transition ${
                        selected
                          ? "bg-indigo-50 border-indigo-500 text-indigo-950 font-medium"
                          : "bg-white border-slate-200 hover:bg-slate-50 text-slate-700"
                      }`}
                    >
                      <input
                        type="radio"
                        name={`q_${q.id}`}
                        value={opt.key}
                        checked={selected}
                        onChange={() =>
                          setAnswers((prev) => ({ ...prev, [q.id]: opt.key }))
                        }
                        className="accent-indigo-600"
                      />
                      <span className="font-bold text-xs w-5">{opt.key}.</span>
                      <span className="text-sm">{opt.text}</span>
                    </label>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-1.5 select-text">
                <textarea
                  rows={5}
                  value={answers[q.id] || ""}
                  onChange={(e) =>
                    setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                  }
                  onPaste={(e) => {
                    e.preventDefault();
                    handleBlockedPaste(idx + 1);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    handleBlockedPaste(idx + 1);
                  }}
                  onContextMenu={(e) => e.preventDefault()}
                  onKeyDown={(e) => {
                    if (
                      ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v") ||
                      (e.shiftKey && e.key === "Insert")
                    ) {
                      e.preventDefault();
                      handleBlockedPaste(idx + 1);
                    }
                  }}
                  placeholder="Ketik jawaban uraian Anda di sini (fitur paste dinonaktifkan)..."
                  className="w-full px-4 py-3 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500"
                />
                <p className="text-[11px] text-slate-400">
                  * Paste (Ctrl+V / klik kanan) dan drag-drop dinonaktifkan pada lembar jawaban
                  uraian.
                </p>
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="flex justify-end pb-8">
        <button
          onClick={() => {
            if (confirm("Yakin ingin mengumpulkan semua jawaban sekarang?")) {
              handleSubmitQuiz();
            }
          }}
          disabled={submitting}
          className="px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-semibold text-sm inline-flex items-center gap-2 shadow-md cursor-pointer"
        >
          {submitting ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Send className="w-4 h-4" />
          )}
          Kumpulkan Jawaban
        </button>
      </div>
    </div>
  );
}
