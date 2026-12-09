"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, CameraOff, AlertTriangle, ShieldCheck } from "lucide-react";

export type ProctorEvent = "looking_down" | "phone_detected" | "camera_off";

interface Props {
  active: boolean;
  onCameraReadyChange?: (ready: boolean, errorMsg?: string) => void;
  onViolation?: (event: ProctorEvent, detail: string) => void;
  compact?: boolean;
}

interface DetectedFaceBox {
  boundingBox: { x: number; y: number; width: number; height: number };
}

type FaceDetectorCtor = new (opts?: { fastMode?: boolean; maxDetectedFaces?: number }) => {
  detect: (source: HTMLVideoElement | HTMLCanvasElement) => Promise<DetectedFaceBox[]>;
};

/**
 * Widget Pengawasan Kamera AI Real-Time:
 * 1. Memastikan kamera aktif (ON) selama ujian/praktikum berlangsung.
 * 2. Mendeteksi mahasiswa menunduk (pergeseran posisi wajah/skin centroid ke bawah atau keluar layar).
 * 3. Mendeteksi indikasi memotret layar dengan perangkat lain (lonjakan kilatan/pantulan layar HP
 *    atau objek perangkat yang menghalangi wajah/kamera).
 */
export default function CameraProctorWidget({
  active,
  onCameraReadyChange,
  onViolation,
  compact = true,
}: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [alertState, setAlertState] = useState<{
    type: ProctorEvent | null;
    text: string;
  }>({ type: null, text: "Kamera AI Aktif" });

  // Calibration & consecutive counters
  const baselineRef = useRef<{
    samples: number;
    avgY: number;
    avgSkin: number;
    avgBright: number;
    avgDark: number;
  }>({ samples: 0, avgY: 0.45, avgSkin: 120, avgBright: 0.05, avgDark: 0.1 });

  const countersRef = useRef({
    lookingDown: 0,
    phoneGlare: 0,
    cameraCovered: 0,
    lastViolationAt: {} as Record<string, number>,
  });

  const onReadyRef = useRef(onCameraReadyChange);
  const onViolationRef = useRef(onViolation);
  useEffect(() => {
    onReadyRef.current = onCameraReadyChange;
  }, [onCameraReadyChange]);
  useEffect(() => {
    onViolationRef.current = onViolation;
  }, [onViolation]);

  useEffect(() => {
    let cancelled = false;

    async function startCamera() {
      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        const msg = "Browser tidak mendukung akses kamera. Gunakan Chrome/Edge terbaru.";
        setCameraError(msg);
        setCameraReady(false);
        onReadyRef.current?.(false, msg);
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user", width: { ideal: 320 }, height: { ideal: 240 } },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }

        const track = stream.getVideoTracks()[0];
        if (track) {
          track.onended = () => {
            setCameraReady(false);
            setCameraError("Kamera terputus/dimatikan!");
            setAlertState({ type: "camera_off", text: "Kamera Dimatikan!" });
            onReadyRef.current?.(false, "Kamera dimatikan saat ujian.");
            onViolationRef.current?.(
              "camera_off",
              "Kamera dimatikan atau terputus di tengah pengerjaan."
            );
          };
        }

        setCameraError(null);
        setCameraReady(true);
        onReadyRef.current?.(true);
      } catch (err) {
        const msg =
          err instanceof Error && err.name === "NotAllowedError"
            ? "Izin kamera ditolak! Anda WAJIB mengaktifkan kamera untuk mengerjakan."
            : "Kamera tidak ditemukan atau sedang dipakai aplikasi lain.";
        setCameraError(msg);
        setCameraReady(false);
        onReadyRef.current?.(false, msg);
      }
    }

    startCamera();

    return () => {
      cancelled = true;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, []);

  // Loop analisis frame kamera setiap 900ms saat ujian aktif
  useEffect(() => {
    if (!active || !cameraReady) return;

    const win = window as unknown as { FaceDetector?: FaceDetectorCtor };
    const faceDetector = win.FaceDetector
      ? new win.FaceDetector({ fastMode: true, maxDetectedFaces: 2 })
      : null;

    const triggerWithCooldown = (
      event: ProctorEvent,
      detail: string,
      shortText: string,
      cooldownMs = 10000
    ) => {
      const now = Date.now();
      const last = countersRef.current.lastViolationAt[event] || 0;
      setAlertState({ type: event, text: shortText });
      if (now - last >= cooldownMs) {
        countersRef.current.lastViolationAt[event] = now;
        onViolationRef.current?.(event, detail);
      }
    };

    const interval = setInterval(async () => {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas || video.readyState < 2) return;

      const track = streamRef.current?.getVideoTracks()[0];
      if (!track || track.readyState !== "live" || !track.enabled) {
        triggerWithCooldown(
          "camera_off",
          "Kamera dinonaktifkan saat pengerjaan berlangsung.",
          "Kamera Nonaktif!"
        );
        return;
      }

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
      let skinYSum = 0;
      const totalPixels = W * H;

      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const idx = (y * W + x) * 4;
          const r = img[idx];
          const g = img[idx + 1];
          const b = img[idx + 2];

          const luma = 0.299 * r + 0.587 * g + 0.114 * b;
          sumLuma += luma;
          sumLumaSq += luma * luma;

          // Kilatan cahaya / layar HP terang
          if (luma > 238) brightPixels++;

          // Objek gelap di area tengah (misal HP diangkat di depan kamera)
          if (luma < 35 && x > W * 0.2 && x < W * 0.8 && y > H * 0.15 && y < H * 0.85) {
            darkCenterPixels++;
          }

          // Deteksi piksel kulit (YCbCr range standar)
          const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
          const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
          if (r > 65 && g > 35 && b > 20 && cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173) {
            skinPixels++;
            skinYSum += y / H;
          }
        }
      }

      const meanLuma = sumLuma / totalPixels;
      const variance = sumLumaSq / totalPixels - meanLuma * meanLuma;
      const brightRatio = brightPixels / totalPixels;
      const darkCenterRatio = darkCenterPixels / (W * 0.6 * H * 0.7);
      let faceCenterY = skinPixels > 25 ? skinYSum / skinPixels : -1;
      let faceDetectedByApi = false;

      // Gunakan native FaceDetector API jika didukung browser (Chrome/Edge)
      if (faceDetector) {
        try {
          const faces = await faceDetector.detect(video);
          if (faces.length > 0 && video.videoHeight > 0) {
            faceDetectedByApi = true;
            const box = faces[0].boundingBox;
            faceCenterY = (box.y + box.height / 2) / video.videoHeight;
          }
        } catch {
          // fallback ke skin centroid
        }
      }

      // 1. Deteksi Kamera Tertutup / Gelap Total
      if (variance < 16 || meanLuma < 14) {
        countersRef.current.cameraCovered += 1;
        if (countersRef.current.cameraCovered >= 3) {
          triggerWithCooldown(
            "camera_off",
            "Lensa kamera terdeteksi tertutup atau terlalu gelap.",
            "Kamera Tertutup!"
          );
        }
        return;
      } else {
        countersRef.current.cameraCovered = 0;
      }

      // Kalibrasi 4 frame awal sebagai posisi wajah normal menghadap layar
      const base = baselineRef.current;
      if (base.samples < 4) {
        const n = base.samples + 1;
        base.avgY =
          faceCenterY > 0 ? (base.avgY * base.samples + faceCenterY) / n : base.avgY;
        base.avgSkin = (base.avgSkin * base.samples + skinPixels) / n;
        base.avgBright = (base.avgBright * base.samples + brightRatio) / n;
        base.avgDark = (base.avgDark * base.samples + darkCenterRatio) / n;
        base.samples = n;
        setAlertState({ type: null, text: "Kamera AI Aktif" });
        return;
      }

      // 2. Deteksi Indikasi Memotret Layar / Perangkat Lain (HP)
      const glareSpike = brightRatio - base.avgBright > 0.16 && brightRatio > 0.2;
      const phoneOcclusion =
        darkCenterRatio - base.avgDark > 0.28 &&
        skinPixels < base.avgSkin * 0.55 &&
        !faceDetectedByApi;

      if (glareSpike || phoneOcclusion) {
        countersRef.current.phoneGlare += 1;
        if (countersRef.current.phoneGlare >= 2) {
          triggerWithCooldown(
            "phone_detected",
            glareSpike
              ? "Terindikasi memotret layar / kilatan cahaya perangkat lain di depan kamera."
              : "Terindikasi mengangkat perangkat lain (HP/kamera) yang menutupi area wajah.",
            "Indikasi HP / Memotret!"
          );
          return;
        }
      } else {
        countersRef.current.phoneGlare = 0;
      }

      // 3. Deteksi Mahasiswa Menunduk / Wajah Meninggalkan Layar
      const shiftedDown = faceCenterY > 0 && faceCenterY - base.avgY > 0.14;
      const veryLow = faceCenterY > 0.7;
      const faceMissing = !faceDetectedByApi && skinPixels < Math.max(20, base.avgSkin * 0.32);

      if (shiftedDown || veryLow || faceMissing) {
        countersRef.current.lookingDown += 1;
        if (countersRef.current.lookingDown >= 3) {
          triggerWithCooldown(
            "looking_down",
            faceMissing
              ? "Wajah tidak terlihat di kamera / mahasiswa menunduk terlalu rendah."
              : "Mahasiswa terdeteksi menunduk atau mengalihkan pandangan dari layar.",
            "Terdeteksi Menunduk!"
          );
          return;
        }
      } else {
        countersRef.current.lookingDown = 0;
        setAlertState({ type: null, text: "Kamera AI Aktif" });
      }
    }, 900);

    return () => clearInterval(interval);
  }, [active, cameraReady]);

  if (!compact) {
    // Tampilan kartu pra-mulai (wajib ON kamera sebelum bisa klik Mulai)
    return (
      <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
            {cameraReady ? (
              <Camera className="w-4 h-4 text-emerald-600" />
            ) : (
              <CameraOff className="w-4 h-4 text-red-600" />
            )}
            Verifikasi Kamera Pengawas (Wajib Aktif)
          </p>
          <span
            className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
              cameraReady
                ? "bg-emerald-100 text-emerald-700"
                : "bg-red-100 text-red-700"
            }`}
          >
            {cameraReady ? "Kamera ON" : "Kamera OFF"}
          </span>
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
        <canvas ref={canvasRef} className="hidden" />
        <p className="text-[11px] text-slate-600 text-center">
          Sistem AI akan memantau kamera selama pengerjaan untuk mendeteksi menunduk atau
          aktivitas memotret layar dengan perangkat lain.
        </p>
      </div>
    );
  }

  // Floating PiP widget selama mengerjakan ujian / praktikum
  return (
    <div
      className={`fixed bottom-3 left-3 z-40 w-40 sm:w-44 rounded-2xl overflow-hidden border-2 shadow-xl bg-slate-950 transition ${
        alertState.type ? "border-red-500 ring-2 ring-red-400/50" : "border-emerald-500/80"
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
        {!cameraReady && (
          <div className="absolute inset-0 bg-red-950/90 flex flex-col items-center justify-center p-2 text-center text-white">
            <CameraOff className="w-5 h-5 text-red-300 mb-1" />
            <p className="text-[10px] font-bold">Kamera Mati!</p>
          </div>
        )}
      </div>
      <div
        className={`px-2 py-1 text-[10px] font-bold flex items-center gap-1 truncate ${
          alertState.type
            ? "bg-red-600 text-white"
            : "bg-slate-900 text-emerald-300"
        }`}
      >
        {alertState.type ? (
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
