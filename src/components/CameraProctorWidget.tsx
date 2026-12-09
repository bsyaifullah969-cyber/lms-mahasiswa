"use client";

import { useEffect, useRef, useState } from "react";
import {
  ensureCameraStream,
  getActiveScreenStream,
  requestScreenCaptureStream,
  captureWebcamSnapshot,
  captureScreenSnapshot,
} from "@/lib/proctorMedia";
import {
  Camera,
  CameraOff,
  AlertTriangle,
  ShieldCheck,
  Monitor,
  UserCheck,
  UserX,
} from "lucide-react";

export type ProctorEvent =
  | "face_missing"
  | "looking_down"
  | "phone_detected"
  | "camera_off";

export interface ProctorViolationPayload {
  event: ProctorEvent;
  detail: string;
  webcam_snapshot?: string;
  screen_snapshot?: string;
}

interface Props {
  active: boolean;
  onCameraReadyChange?: (ready: boolean, errorMsg?: string) => void;
  onScreenReadyChange?: (ready: boolean) => void;
  onViolation?: (
    event: ProctorEvent,
    detail: string,
    snapshots?: { webcam_snapshot?: string; screen_snapshot?: string }
  ) => void;
  compact?: boolean;
}

interface DetectedFaceBox {
  boundingBox: { x: number; y: number; width: number; height: number };
}

type FaceDetectorCtor = new (opts?: { fastMode?: boolean; maxDetectedFaces?: number }) => {
  detect: (source: HTMLVideoElement | HTMLCanvasElement) => Promise<DetectedFaceBox[]>;
};

/**
 * Widget Pengawasan Kamera AI & Screenshot Sistem Real-Time:
 * Parameter Deteksi Aktif:
 * 1. WAJAH HARUS TETAP DI LAYAR (face_missing): jika wajah hilang/keluar frame > 1.4 dtk.
 * 2. MENUNDUK / MENOLEH (looking_down): jika posisi wajah turun > 8% atau menoleh jauh ke kiri/kanan > 16%.
 * 3. MEMOTRET LAYAR / HP / >1 WAJAH (phone_detected): kilatan/pantulan layar HP, objek menutupi wajah, atau >1 wajah terdeteksi.
 * 4. KAMERA MATI / TERTUTUP (camera_off): stream berhenti atau lensa gelap/tertutup.
 * 5. SCREENSHOT SISTEM OTOMATIS: mengambil foto kamera + screenshot layar sistem saat pelanggaran terjadi agar dapat dilihat dosen.
 */
export default function CameraProctorWidget({
  active,
  onCameraReadyChange,
  onScreenReadyChange,
  onViolation,
  compact = true,
}: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const prevLumaRef = useRef<Float32Array | null>(null);

  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [screenReady, setScreenReady] = useState<boolean>(() => !!getActiveScreenStream());
  const [screenError, setScreenError] = useState<string | null>(null);

  const [faceVisible, setFaceVisible] = useState<boolean>(true);
  const [alertState, setAlertState] = useState<{
    type: ProctorEvent | null;
    text: string;
  }>({ type: null, text: "Wajah Terdeteksi · Aman" });

  // Kalibrasi baseline wajah normal menghadap layar
  const baselineRef = useRef<{
    samples: number;
    avgX: number;
    avgY: number;
    avgSkin: number;
    avgBright: number;
    avgDark: number;
  }>({ samples: 0, avgX: 0.5, avgY: 0.45, avgSkin: 140, avgBright: 0.04, avgDark: 0.08 });

  const countersRef = useRef({
    faceMissing: 0,
    lookingDown: 0,
    phoneGlare: 0,
    cameraCovered: 0,
    lastViolationAt: {} as Record<string, number>,
  });

  const onReadyRef = useRef(onCameraReadyChange);
  const onScreenRef = useRef(onScreenReadyChange);
  const onViolationRef = useRef(onViolation);
  useEffect(() => {
    onReadyRef.current = onCameraReadyChange;
  }, [onCameraReadyChange]);
  useEffect(() => {
    onScreenRef.current = onScreenReadyChange;
  }, [onScreenReadyChange]);
  useEffect(() => {
    onViolationRef.current = onViolation;
  }, [onViolation]);

  // 1. Inisialisasi Kamera (memakai shared stream agar tidak putus saat klik Mulai)
  useEffect(() => {
    let cancelled = false;

    async function initCam() {
      try {
        const stream = await ensureCameraStream();
        if (cancelled) return;

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }

        const track = stream.getVideoTracks()[0];
        if (track) {
          track.onended = () => {
            setCameraReady(false);
            setCameraError("Kamera dimatikan / terputus!");
            setAlertState({ type: "camera_off", text: "Kamera Dimatikan!" });
            onReadyRef.current?.(false, "Kamera dimatikan saat ujian.");
            onViolationRef.current?.(
              "camera_off",
              "Kamera dimatikan atau terputus di tengah pengerjaan.",
              { screen_snapshot: captureScreenSnapshot() }
            );
          };
        }

        setCameraError(null);
        setCameraReady(true);
        onReadyRef.current?.(true);
      } catch (err) {
        if (cancelled) return;
        const msg =
          err instanceof Error && err.name === "NotAllowedError"
            ? "Izin kamera ditolak! Anda WAJIB mengaktifkan kamera untuk mengerjakan."
            : err instanceof Error
            ? err.message
            : "Kamera tidak ditemukan atau sedang dipakai aplikasi lain.";
        setCameraError(msg);
        setCameraReady(false);
        onReadyRef.current?.(false, msg);
      }
    }

    initCam();
    return () => {
      cancelled = true;
    };
  }, []);

  // Pantau status stream screenshot layar sistem
  useEffect(() => {
    const s = getActiveScreenStream();
    if (s) {
      setScreenReady(true);
      onScreenRef.current?.(true);
      const track = s.getVideoTracks()[0];
      if (track) {
        track.onended = () => {
          setScreenReady(false);
          onScreenRef.current?.(false);
        };
      }
    }
  }, []);

  async function handleEnableScreenCapture() {
    setScreenError(null);
    try {
      const stream = await requestScreenCaptureStream();
      setScreenReady(true);
      onScreenRef.current?.(true);
      const track = stream.getVideoTracks()[0];
      if (track) {
        track.onended = () => {
          setScreenReady(false);
          onScreenRef.current?.(false);
        };
      }
    } catch {
      setScreenError(
        "Izin screenshot layar belum diberikan. Klik tombol di atas lalu pilih 'Entire Screen' / layar Anda."
      );
      setScreenReady(false);
      onScreenRef.current?.(false);
    }
  }

  // 2. Loop Analisis Kamera AI Real-Time setiap 700ms
  useEffect(() => {
    if (!active || !cameraReady) return;

    const win = window as unknown as { FaceDetector?: FaceDetectorCtor };
    const faceDetector = win.FaceDetector
      ? new win.FaceDetector({ fastMode: true, maxDetectedFaces: 3 })
      : null;

    const triggerViolation = (
      event: ProctorEvent,
      detail: string,
      shortText: string,
      cooldownMs = 7000
    ) => {
      const now = Date.now();
      const last = countersRef.current.lastViolationAt[event] || 0;
      setAlertState({ type: event, text: shortText });
      if (now - last >= cooldownMs) {
        countersRef.current.lastViolationAt[event] = now;
        const webcam_snapshot = captureWebcamSnapshot(videoRef.current);
        const screen_snapshot = captureScreenSnapshot();
        onViolationRef.current?.(event, detail, {
          webcam_snapshot,
          screen_snapshot,
        });
      }
    };

    const interval = setInterval(async () => {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas || video.readyState < 2) return;

      const W = 80;
      const H = 60;
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;

      ctx.drawImage(video, 0, 0, W, H);
      const img = ctx.getImageData(0, 0, W, H).data;

      let sumLuma = 0;
      let sumLumaSq = 0;
      let brightPixels = 0;
      let darkCenterPixels = 0;
      let skinPixels = 0;
      let skinXSum = 0;
      let skinYSum = 0;
      let motionPixels = 0;

      const totalPixels = W * H;
      const currLuma = new Float32Array(totalPixels);
      const prevLuma = prevLumaRef.current;

      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const pIdx = y * W + x;
          const idx = pIdx * 4;
          const r = img[idx];
          const g = img[idx + 1];
          const b = img[idx + 2];

          const luma = 0.299 * r + 0.587 * g + 0.114 * b;
          currLuma[pIdx] = luma;
          sumLuma += luma;
          sumLumaSq += luma * luma;

          if (prevLuma && Math.abs(luma - prevLuma[pIdx]) > 32) {
            motionPixels++;
          }

          if (luma > 232) brightPixels++;

          if (luma < 42 && x > W * 0.18 && x < W * 0.82 && y > H * 0.12 && y < H * 0.88) {
            darkCenterPixels++;
          }

          // YCbCr skin detector
          const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
          const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
          if (r > 60 && g > 30 && b > 18 && cb >= 75 && cb <= 130 && cr >= 131 && cr <= 176) {
            skinPixels++;
            skinXSum += x / W;
            skinYSum += y / H;
          }
        }
      }
      prevLumaRef.current = currLuma;

      const meanLuma = sumLuma / totalPixels;
      const variance = sumLumaSq / totalPixels - meanLuma * meanLuma;
      const brightRatio = brightPixels / totalPixels;
      const darkCenterRatio = darkCenterPixels / (W * 0.64 * H * 0.76);
      const motionRatio = motionPixels / totalPixels;

      let faceCount = 0;
      let faceCenterX = skinPixels >= 45 ? skinXSum / skinPixels : -1;
      let faceCenterY = skinPixels >= 45 ? skinYSum / skinPixels : -1;
      let usedFaceApi = false;

      if (faceDetector) {
        try {
          const faces = await faceDetector.detect(video);
          usedFaceApi = true;
          faceCount = faces.length;
          if (faces.length > 0 && video.videoWidth > 0 && video.videoHeight > 0) {
            const box = faces[0].boundingBox;
            faceCenterX = (box.x + box.width / 2) / video.videoWidth;
            faceCenterY = (box.y + box.height / 2) / video.videoHeight;
          } else {
            faceCenterX = -1;
            faceCenterY = -1;
          }
        } catch {
          usedFaceApi = false;
        }
      } else {
        faceCount = skinPixels >= 55 ? 1 : 0;
      }

      // PARAMETER 1: Kamera Tertutup / Gelap Total
      if (variance < 22 || meanLuma < 18) {
        setFaceVisible(false);
        countersRef.current.cameraCovered += 1;
        if (countersRef.current.cameraCovered >= 2) {
          triggerViolation(
            "camera_off",
            "Lensa kamera terdeteksi tertutup atau terlalu gelap.",
            "Kamera Tertutup!"
          );
        }
        return;
      } else {
        countersRef.current.cameraCovered = 0;
      }

      // Kalibrasi 3 frame pertama (wajah wajib terlihat)
      const base = baselineRef.current;
      if (base.samples < 3 && faceCenterY > 0) {
        const n = base.samples + 1;
        base.avgX = (base.avgX * base.samples + faceCenterX) / n;
        base.avgY = (base.avgY * base.samples + faceCenterY) / n;
        base.avgSkin = (base.avgSkin * base.samples + skinPixels) / n;
        base.avgBright = (base.avgBright * base.samples + brightRatio) / n;
        base.avgDark = (base.avgDark * base.samples + darkCenterRatio) / n;
        base.samples = n;
        setFaceVisible(true);
        setAlertState({ type: null, text: "Wajah Terdeteksi · Aman" });
        return;
      }

      // PARAMETER 2: >1 Wajah atau Indikasi Memotret Layar / HP di Depan Kamera
      const multiFace = usedFaceApi && faceCount > 1;
      const glareSpike = brightRatio - base.avgBright > 0.09 && brightRatio > 0.13;
      const phoneOcclusion =
        (darkCenterRatio - base.avgDark > 0.2 || motionRatio > 0.22) &&
        (faceCount === 0 || skinPixels < base.avgSkin * 0.62);

      if (multiFace || glareSpike || phoneOcclusion) {
        countersRef.current.phoneGlare += 1;
        if (countersRef.current.phoneGlare >= 2) {
          triggerViolation(
            "phone_detected",
            multiFace
              ? `Terdeteksi ${faceCount} wajah di depan kamera (indikasi dibantu orang lain).`
              : glareSpike
              ? "Terindikasi memotret layar / pantulan cahaya layar HP di depan kamera."
              : "Terindikasi mengangkat perangkat lain (HP/buku) yang menutupi area wajah.",
            multiFace ? `Terdeteksi ${faceCount} Wajah!` : "Indikasi HP / Memotret!"
          );
          return;
        }
      } else {
        countersRef.current.phoneGlare = 0;
      }

      // PARAMETER 3: WAJAH HARUS TETAP ADA DI LAYAR (face_missing)
      const noFace =
        (usedFaceApi && faceCount === 0) ||
        (!usedFaceApi && skinPixels < Math.max(45, base.avgSkin * 0.42));

      if (noFace) {
        setFaceVisible(false);
        countersRef.current.faceMissing += 1;
        if (countersRef.current.faceMissing >= 2) {
          triggerViolation(
            "face_missing",
            "Wajah tidak terdeteksi di layar! Parameter ujian mewajibkan wajah tetap terlihat di kamera.",
            "Wajah Hilang dari Layar!"
          );
          return;
        }
      } else {
        setFaceVisible(true);
        countersRef.current.faceMissing = 0;
      }

      // PARAMETER 4: MENUNDUK / MENOLEH JAUH (looking_down)
      const shiftedDown = faceCenterY > 0 && faceCenterY - base.avgY > 0.085;
      const lowZone = faceCenterY > 0.63;
      const turnedAway = faceCenterX > 0 && Math.abs(faceCenterX - base.avgX) > 0.16;

      if (shiftedDown || lowZone || turnedAway) {
        countersRef.current.lookingDown += 1;
        if (countersRef.current.lookingDown >= 2) {
          triggerViolation(
            "looking_down",
            turnedAway
              ? "Terdeteksi menoleh / mengalihkan pandangan ke samping layar."
              : "Terdeteksi menunduk (posisi wajah turun dari layar, indikasi melihat catatan/HP).",
            turnedAway ? "Terdeteksi Menoleh!" : "Terdeteksi Menunduk!"
          );
          return;
        }
      } else {
        countersRef.current.lookingDown = 0;
        setAlertState({ type: null, text: "Wajah Terdeteksi · Aman" });
      }
    }, 700);

    return () => clearInterval(interval);
  }, [active, cameraReady]);

  if (!compact) {
    return (
      <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
            {cameraReady ? (
              <Camera className="w-4 h-4 text-emerald-600" />
            ) : (
              <CameraOff className="w-4 h-4 text-red-600" />
            )}
            Verifikasi Kamera AI &amp; Izin Screenshot Layar Sistem
          </p>
          <div className="flex items-center gap-1.5">
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                cameraReady
                  ? "bg-emerald-100 text-emerald-700"
                  : "bg-red-100 text-red-700"
              }`}
            >
              {cameraReady ? "Kamera ON" : "Kamera OFF"}
            </span>
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                screenReady
                  ? "bg-indigo-100 text-indigo-700"
                  : "bg-amber-100 text-amber-800"
              }`}
            >
              {screenReady ? "Screenshot Aktif" : "Izin Layar Opsional/Disarankan"}
            </span>
          </div>
        </div>

        <div className="relative w-full max-w-xs mx-auto aspect-video rounded-xl overflow-hidden bg-slate-900 border border-slate-300">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="w-full h-full object-cover scale-x-[-1]"
          />
          {!cameraReady && (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center text-white bg-slate-900/90">
              <CameraOff className="w-8 h-8 text-red-400 mb-2" />
              <p className="text-xs font-semibold">
                {cameraError || "Meminta izin akses kamera..."}
              </p>
            </div>
          )}
        </div>

        {/* Tombol Perizinan Screenshot Layar Sistem */}
        <div className="flex flex-col items-center gap-1.5">
          <button
            type="button"
            onClick={handleEnableScreenCapture}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer transition ${
              screenReady
                ? "bg-emerald-50 border border-emerald-300 text-emerald-800"
                : "bg-indigo-600 hover:bg-indigo-700 text-white"
            }`}
          >
            <Monitor className="w-4 h-4" />
            {screenReady
              ? "Izin Screenshot Layar Sistem Aktif ✓"
              : "Izinkan Screenshot Layar Sistem (Bukti untuk Dosen)"}
          </button>
          {screenError && (
            <p className="text-[11px] text-amber-700 text-center">{screenError}</p>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[10px] text-slate-600 pt-1">
          <div className="bg-white rounded-lg border border-slate-200 px-2 py-1.5 text-center font-semibold">
            👤 Wajah Wajib di Layar
          </div>
          <div className="bg-white rounded-lg border border-slate-200 px-2 py-1.5 text-center font-semibold">
            ⬇️ Deteksi Menunduk/Menoleh
          </div>
          <div className="bg-white rounded-lg border border-slate-200 px-2 py-1.5 text-center font-semibold">
            📱 Deteksi HP / &gt;1 Wajah
          </div>
          <div className="bg-white rounded-lg border border-slate-200 px-2 py-1.5 text-center font-semibold">
            📸 Auto-Screenshot ke Dosen
          </div>
        </div>
        <canvas ref={canvasRef} className="hidden" />
      </div>
    );
  }

  // Floating PiP Widget selama pengerjaan dengan indikator parameter live
  return (
    <div
      className={`fixed bottom-3 left-3 z-40 w-44 sm:w-48 rounded-2xl overflow-hidden border-2 shadow-xl bg-slate-950 transition ${
        alertState.type || !faceVisible
          ? "border-red-500 ring-2 ring-red-400/60"
          : "border-emerald-500/80"
      }`}
    >
      <div className="relative aspect-video bg-slate-900">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className="w-full h-full object-cover scale-x-[-1]"
        />
        <div className="absolute top-1.5 left-1.5 flex items-center gap-1">
          <span
            className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-bold ${
              faceVisible ? "bg-emerald-600/90 text-white" : "bg-red-600/95 text-white animate-pulse"
            }`}
          >
            {faceVisible ? <UserCheck className="w-2.5 h-2.5" /> : <UserX className="w-2.5 h-2.5" />}
            {faceVisible ? "Wajah OK" : "No Face!"}
          </span>
          {screenReady && (
            <span className="px-1.5 py-0.5 rounded bg-indigo-600/90 text-white text-[9px] font-bold">
              REC
            </span>
          )}
        </div>
        {!cameraReady && (
          <div className="absolute inset-0 bg-red-950/90 flex flex-col items-center justify-center p-2 text-center text-white">
            <CameraOff className="w-5 h-5 text-red-300 mb-1" />
            <p className="text-[10px] font-bold">Kamera Mati!</p>
          </div>
        )}
      </div>
      <div
        className={`px-2 py-1 text-[10px] font-bold flex items-center gap-1 truncate ${
          alertState.type || !faceVisible
            ? "bg-red-600 text-white"
            : "bg-slate-900 text-emerald-300"
        }`}
      >
        {alertState.type || !faceVisible ? (
          <AlertTriangle className="w-3 h-3 shrink-0" />
        ) : (
          <ShieldCheck className="w-3 h-3 shrink-0" />
        )}
        <span className="truncate">{alertState.text}</span>
      </div>
      <canvas ref={canvasRef} className="hidden" />
    </div>
  );
}
