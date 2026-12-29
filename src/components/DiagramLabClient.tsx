"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { createClient } from "@/lib/supabase/client";
import DiagramEditorCanvas, { EMPTY_DIAGRAM } from "@/components/DiagramEditorCanvas";
import type { ProctorEvent } from "@/components/CameraProctorWidget";
import RemoteCheckBanner from "@/components/RemoteCheckBanner";

const CameraProctorWidget = dynamic(
  () => import("@/components/CameraProctorWidget"),
  { ssr: false }
);
import {
  ensureCameraStream,
  sendProctorEvidenceToBackend,
  stopAllProctorStreams,
} from "@/lib/proctorMedia";
import type {
  ActivityLogEntry,
  Assessment,
  DiagramData,
  NetworkLabSubmission,
  Profile,
} from "@/types/database";
import {
  ArrowLeft,
  Save,
  Send,
  Loader2,
  CheckCircle2,
  Clock,
  Lock,
  PanelLeftClose,
  PanelLeftOpen,
  FileText,
  Maximize2,
  ShieldAlert,
} from "lucide-react";

interface Props {
  courseId: string;
  courseName: string;
  profile: Profile;
  assessment: Assessment;
  initialSubmission: NetworkLabSubmission | null;
  mode: "student" | "preview" | "review";
  reviewStudentName?: string;
}

export default function DiagramLabClient({
  courseId,
  courseName,
  profile,
  assessment,
  initialSubmission,
  mode,
  reviewStudentName,
}: Props) {
  const [submitted, setSubmitted] = useState<boolean>(
    initialSubmission?.status === "submitted"
  );
  const isReadOnly = mode === "review" || submitted;
  const requireCamera =
    mode === "student" && !submitted && assessment.require_camera !== false;
  const requireRemoteCheck =
    mode === "student" && !submitted && assessment.require_remote_check !== false;

  const [cameraReady, setCameraReady] = useState<boolean>(!requireCamera);
  const [cameraStatusLabel, setCameraStatusLabel] = useState<string>(
    requireCamera ? "Mempersiapkan Kamera & Data Training..." : ""
  );
  const [cameraPaused, setCameraPaused] = useState<boolean>(false);
  const [cameraPauseReason, setCameraPauseReason] = useState<string>("");
  const [isRemoteBlocked, setIsRemoteBlocked] = useState<boolean>(requireRemoteCheck);
  const [started, setStarted] = useState<boolean>(mode !== "student" || submitted);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(false);
  const [showSubmitModal, setShowSubmitModal] = useState<boolean>(false);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(
    initialSubmission?.last_saved_at || null
  );
  const [toast, setToast] = useState<string | null>(null);

  const hasTimeLimit =
    assessment.duration_minutes !== null &&
    assessment.duration_minutes !== undefined &&
    assessment.duration_minutes > 0;
  const [secondsLeft, setSecondsLeft] = useState<number>(
    hasTimeLimit ? (assessment.duration_minutes || 60) * 60 : 0
  );

  const [diagram, setDiagram] = useState<DiagramData>(() => {
    const topo = initialSubmission?.topology as unknown as { diagram?: DiagramData } | undefined;
    if (topo?.diagram && Array.isArray(topo.diagram.nodes)) {
      return topo.diagram;
    }
    return EMPTY_DIAGRAM;
  });

  const [tabSwitchCount, setTabSwitchCount] = useState<number>(
    initialSubmission?.tab_switch_count || 0
  );
  const [activityLogs, setActivityLogs] = useState<ActivityLogEntry[]>(
    initialSubmission?.activity_logs || []
  );

  const diagramRef = useRef(diagram);
  const logsRef = useRef(activityLogs);
  const countRef = useRef(tabSwitchCount);
  useEffect(() => {
    diagramRef.current = diagram;
  }, [diagram]);
  useEffect(() => {
    logsRef.current = activityLogs;
  }, [activityLogs]);
  useEffect(() => {
    countRef.current = tabSwitchCount;
  }, [tabSwitchCount]);

  const saveProgress = useCallback(
    async (targetStatus: "draft" | "submitted" = "draft", silent = false) => {
      if (mode !== "student" || submitted) return false;
      if (targetStatus === "submitted") {
        setShowSubmitModal(false);
        setSubmitting(true);
      } else if (!silent) {
        setSaving(true);
      }

      const supabase = createClient();
      const now = new Date().toISOString();
      const { error } = await supabase.from("network_lab_submissions").upsert(
        {
          assessment_id: assessment.id,
          student_id: profile.id,
          topology: { nodes: [], links: [], diagram: diagramRef.current },
          ping_logs: [],
          status: targetStatus,
          tab_switch_count: countRef.current,
          total_away_seconds: 0,
          activity_logs: logsRef.current,
          last_saved_at: now,
          ...(targetStatus === "submitted" ? { submitted_at: now } : {}),
        },
        { onConflict: "assessment_id,student_id" }
      );

      if (targetStatus === "submitted") setSubmitting(false);
      else if (!silent) setSaving(false);

      if (error) {
        if (!silent) alert("Gagal menyimpan diagram: " + error.message);
        return false;
      }

      setLastSavedAt(now);
      if (targetStatus === "submitted") {
        setSubmitted(true);
        stopAllProctorStreams();
        setToast("Diagram berhasil dikumpulkan! Lembar kerja kini terkunci (Mode Lihat Saja).");
        setTimeout(() => setToast(null), 4000);
      } else if (!silent) {
        setToast("Diagram berhasil disimpan!");
        setTimeout(() => setToast(null), 2500);
      }
      return true;
    },
    [assessment.id, mode, profile.id, submitted]
  );

  // Auto-save setiap 30 detik
  useEffect(() => {
    if (!started || submitted || mode !== "student") return;
    const t = setInterval(() => saveProgress("draft", true), 30000);
    return () => clearInterval(t);
  }, [started, submitted, mode, saveProgress]);

  // Countdown timer (ter-pause otomatis saat kamera OFF)
  useEffect(() => {
    if (!started || submitted || mode !== "student" || !hasTimeLimit || cameraPaused) return;
    const interval = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          saveProgress("submitted", false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [started, submitted, mode, hasTimeLimit, cameraPaused, saveProgress]);

  const handleCameraViolation = useCallback(
    (
      event: ProctorEvent,
      detail: string,
      snapshots?: { webcam_snapshot?: string; screen_snapshot?: string }
    ) => {
      const nextCount = countRef.current + 1;
      const snapCount = logsRef.current.filter(
        (l) => l.webcam_snapshot || l.screen_snapshot
      ).length;
      const nextLogs: ActivityLogEntry[] = [
        ...logsRef.current,
        {
          event,
          timestamp: new Date().toISOString(),
          detail,
          ...(snapCount < 12 && snapshots?.webcam_snapshot
            ? { webcam_snapshot: snapshots.webcam_snapshot }
            : {}),
          ...(snapCount < 12 && snapshots?.screen_snapshot
            ? { screen_snapshot: snapshots.screen_snapshot }
            : {}),
        },
      ];
      countRef.current = nextCount;
      logsRef.current = nextLogs;
      setTabSwitchCount(nextCount);
      setActivityLogs(nextLogs);
      setToast(`⚠️ Peringatan Pengawas AI: ${detail}`);
      setTimeout(() => setToast(null), 4500);
      sendProctorEvidenceToBackend({
        targetType: "lab",
        assessmentId: assessment.id,
        event,
        detail,
        webcam_snapshot: snapshots?.webcam_snapshot,
        screen_snapshot: snapshots?.screen_snapshot,
      });
    },
    [assessment.id]
  );

  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;

  if (!started) {
    return (
      <div className="max-w-2xl mx-auto space-y-4">
        <Link
          href={`/courses/${courseId}`}
          className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-indigo-600"
        >
          <ArrowLeft className="w-4 h-4" /> Kembali ke {courseName}
        </Link>
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-5">
          <div>
            <span className="px-2.5 py-0.5 rounded-full bg-purple-50 text-purple-800 text-xs font-bold">
              Praktikum Diagram (Draw.io) ·{" "}
              {hasTimeLimit ? `${assessment.duration_minutes} Menit` : "Tanpa Batas Waktu"}
            </span>
            <h1 className="text-2xl font-bold text-slate-900 mt-2">{assessment.title}</h1>
            {assessment.description && (
              <p className="text-sm text-slate-600 mt-1">{assessment.description}</p>
            )}
          </div>
          {assessment.lab_instructions && (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 whitespace-pre-wrap">
              <p className="font-bold text-slate-900 mb-1">Instruksi Praktikum Diagram:</p>
              {assessment.lab_instructions}
            </div>
          )}

          {requireCamera && (
            <CameraProctorWidget
              active={false}
              compact={false}
              referenceEmbedding={profile.face_embedding}
              referenceSamples={profile.face_training_samples}
              onCameraReadyChange={(ready, statusMsg) => {
                setCameraReady(ready);
                setCameraStatusLabel(statusMsg || "");
              }}
            />
          )}

          {requireRemoteCheck && (
            <RemoteCheckBanner
              onStatusChange={(remote) => setIsRemoteBlocked(remote)}
            />
          )}

          <button
            type="button"
            disabled={(requireRemoteCheck && isRemoteBlocked) || (requireCamera && !cameraReady)}
            onClick={() => setStarted(true)}
            className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
          >
            {requireCamera && !cameraReady ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : requireRemoteCheck && isRemoteBlocked ? (
              <ShieldAlert className="w-4 h-4" />
            ) : (
              <Maximize2 className="w-4 h-4" />
            )}
            {requireRemoteCheck && isRemoteBlocked
              ? "Selesaikan Verifikasi Geser CDP di Atas"
              : requireCamera && !cameraReady
              ? cameraStatusLabel || "Memproses Data Training Wajah..."
              : "Mulai Praktikum Diagram"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-[calc(100vh-2rem)] min-h-[600px] bg-slate-100 rounded-2xl border border-slate-200 overflow-hidden relative">
      {/* HEADER */}
      <div className="bg-slate-900 text-white px-3 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Link
            href={
              mode === "review"
                ? `/courses/${courseId}/assessments/${assessment.id}/results`
                : `/courses/${courseId}`
            }
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <button
            type="button"
            onClick={() => setSidebarOpen(!sidebarOpen)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold cursor-pointer"
          >
            {sidebarOpen ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeftOpen className="w-4 h-4" />}
            Soal
          </button>
          <div className="min-w-0">
            <p className="text-sm font-bold truncate">
              {assessment.title}
              {mode === "review" && (
                <span className="ml-2 px-2 py-0.5 rounded bg-purple-500/20 text-purple-300 text-[10px]">
                  Review: {reviewStudentName || "Mahasiswa"}
                </span>
              )}
            </p>
            <p className="text-[11px] text-slate-400">
              {lastSavedAt
                ? `Tersimpan: ${new Date(lastSavedAt).toLocaleTimeString("id-ID")}`
                : "Auto-save 30 dtk"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {mode === "student" && !submitted && (
            hasTimeLimit ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold font-mono bg-indigo-500/25 text-indigo-200">
                <Clock className="w-3.5 h-3.5" />
                {String(mins).padStart(2, "0")}:{String(secs).padStart(2, "0")}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-emerald-500/20 text-emerald-200">
                <Clock className="w-3.5 h-3.5" /> Tanpa Batas Waktu
              </span>
            )
          )}

          {!isReadOnly && (
            <>
              <button
                type="button"
                onClick={() => saveProgress("draft", false)}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-white text-xs font-semibold cursor-pointer"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                Simpan
              </button>
              {mode === "student" && (
                <button
                  type="button"
                  onClick={() => setShowSubmitModal(true)}
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  Kumpulkan
                </button>
              )}
            </>
          )}

          {submitted && mode === "student" && (
            <span className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 text-xs font-bold">
              <CheckCircle2 className="w-3.5 h-3.5" /> Terkumpul
            </span>
          )}
        </div>
      </div>

      {submitted && mode === "student" && (
        <div className="bg-emerald-50 border-b border-emerald-200 px-4 py-2 text-xs text-emerald-900 font-semibold flex items-center gap-2">
          <Lock className="w-3.5 h-3.5" />
          Praktikum Diagram sudah dikumpulkan (Mode Lihat Saja). Anda tidak dapat mengubah atau mengumpulkan ulang.
        </div>
      )}

      {toast && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-xs font-semibold text-amber-900">
          {toast}
        </div>
      )}

      <div className="flex-1 flex min-h-0 overflow-hidden">
        {sidebarOpen && (
          <aside className="w-64 bg-white border-r border-slate-200 p-4 overflow-y-auto shrink-0 space-y-2">
            <h3 className="text-xs font-bold text-slate-900 flex items-center gap-1.5 uppercase">
              <FileText className="w-4 h-4 text-indigo-600" />
              Soal &amp; Instruksi
            </h3>
            <p className="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed">
              {assessment.lab_instructions || assessment.description || "Buat diagram sesuai instruksi dosen."}
            </p>
          </aside>
        )}

        <div className="flex-1 p-2 min-w-0">
          <DiagramEditorCanvas
            value={diagram}
            onChange={setDiagram}
            readOnly={isReadOnly}
            heightClass="h-full"
          />
        </div>
      </div>

      {cameraPaused && (
        <div className="fixed inset-0 z-50 bg-slate-950/95 backdrop-blur-md flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white rounded-2xl p-6 text-center space-y-4 shadow-2xl border-2 border-red-500">
            <h2 className="text-xl font-bold text-red-700">
              Praktikum Diagram Tertutup &amp; Ter-Pause (Kamera OFF)
            </h2>
            <p className="text-sm text-slate-700">
              {cameraPauseReason ||
                "Kamera nonaktif atau tertutup. Lembar praktikum ditutup dan timer dijeda hingga kamera aktif kembali."}
            </p>
            <button
              type="button"
              onClick={async () => {
                try {
                  await ensureCameraStream();
                  setCameraPaused(false);
                  setCameraPauseReason("");
                } catch {
                  alert("Gagal mengaktifkan kamera. Pastikan izin kamera di browser aktif.");
                }
              }}
              className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm cursor-pointer"
            >
              Aktifkan Kamera &amp; Lanjutkan
            </button>
          </div>
        </div>
      )}

      {requireCamera && started && !submitted && (
        <CameraProctorWidget
          active={true}
          compact={true}
          referenceEmbedding={profile.face_embedding}
          referenceSamples={profile.face_training_samples}
          onCameraLiveChange={(live, reason) => {
            setCameraPaused(!live);
            setCameraPauseReason(reason || "");
          }}
          onViolation={handleCameraViolation}
        />
      )}

      {showSubmitModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-6 shadow-2xl space-y-4">
            <h3 className="font-bold text-slate-900">Kumpulkan Praktikum Diagram?</h3>
            <p className="text-xs text-slate-600">
              Setelah dikumpulkan, diagram akan dikunci dan tidak dapat diubah lagi.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowSubmitModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => saveProgress("submitted", false)}
                disabled={submitting}
                className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
              >
                {submitting ? "Mengumpulkan..." : "Ya, Kumpulkan"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
