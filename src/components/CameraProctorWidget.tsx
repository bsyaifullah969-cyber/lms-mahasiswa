"use client";

import { useEffect, useRef, useState } from "react";
import {
  ensureCameraStream,
  captureWebcamSnapshot,
  captureLmsPageScreenshot,
} from "@/lib/proctorMedia";
import {
  Camera,
  CameraOff,
  AlertTriangle,
  ShieldCheck,
  UserCheck,
  UserX,
  Loader2,
} from "lucide-react";

export type ProctorEvent =
  | "face_missing"
  | "looking_down"
  | "phone_detected"
  | "camera_off";

interface Props {
  active: boolean;
  onCameraReadyChange?: (ready: boolean, errorMsg?: string) => void;
  onViolation?: (
    event: ProctorEvent,
    detail: string,
    snapshots?: { webcam_snapshot?: string; screen_snapshot?: string }
  ) => void;
  compact?: boolean;
}

// Singleton MediaPipe AI models (dimuat sekali saja di browser agar cepat & hemat memori)
let faceLandmarkerPromise: Promise<import("@mediapipe/tasks-vision").FaceLandmarker> | null =
  null;
let objectDetectorPromise: Promise<import("@mediapipe/tasks-vision").ObjectDetector> | null =
  null;

const WASM_ROOT =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304/wasm";

async function loadFaceLandmarker() {
  if (!faceLandmarkerPromise) {
    faceLandmarkerPromise = (async () => {
      const vision = await import("@mediapipe/tasks-vision");
      const fileset = await vision.FilesetResolver.forVisionTasks(WASM_ROOT);
      return vision.FaceLandmarker.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath:
            "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
          delegate: "GPU",
        },
        runningMode: "VIDEO",
        numFaces: 3,
        outputFacialTransformationMatrixes: true,
        minFaceDetectionConfidence: 0.45,
        minFacePresenceConfidence: 0.45,
        minTrackingConfidence: 0.45,
      }).catch(async () => {
        // Fallback ke CPU jika WebGL/GPU tidak tersedia
        return vision.FaceLandmarker.createFromOptions(fileset, {
          baseOptions: {
            modelAssetPath:
              "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
            delegate: "CPU",
          },
          runningMode: "VIDEO",
          numFaces: 3,
          outputFacialTransformationMatrixes: true,
          minFaceDetectionConfidence: 0.45,
          minFacePresenceConfidence: 0.45,
          minTrackingConfidence: 0.45,
        });
      });
    })();
  }
  return faceLandmarkerPromise;
}

async function loadObjectDetector() {
  if (!objectDetectorPromise) {
    objectDetectorPromise = (async () => {
      const vision = await import("@mediapipe/tasks-vision");
      const fileset = await vision.FilesetResolver.forVisionTasks(WASM_ROOT);
      return vision.ObjectDetector.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath:
            "https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite",
          delegate: "CPU",
        },
        runningMode: "VIDEO",
        scoreThreshold: 0.32,
        maxResults: 6,
      });
    })();
  }
  return objectDetectorPromise;
}

// Daftar objek mencurigakan yang dideteksi AI ObjectDetector (COCO labels)
const SUSPICIOUS_OBJECTS: Record<string, string> = {
  "cell phone": "HP / Smartphone",
  book: "Buku / Catatan",
  laptop: "Laptop Tambahan",
  remote: "Perangkat Elektronik",
  tv: "Layar / Monitor Tambahan",
  tablet: "Tablet",
};

/**
 * Hitung sudut 3D kepala (Yaw = menoleh kiri/kanan, Pitch = menunduk/mendongak)
 * dari 4x4 Facial Transformation Matrix milik MediaPipe FaceLandmarker.
 */
function extractHeadPoseDegrees(matrixData: number[]): { yaw: number; pitch: number } {
  // Column-major 4x4 matrix from MediaPipe:
  // R = [m0 m4 m8; m1 m5 m9; m2 m6 m10]
  const r20 = matrixData[2];
  const r21 = matrixData[6];
  const r22 = matrixData[10];

  const yawRad = Math.atan2(-r20, Math.sqrt(r21 * r21 + r22 * r22));
  const pitchRad = Math.atan2(r21, r22);

  return {
    yaw: Math.round((yawRad * 180) / Math.PI),
    pitch: Math.round((pitchRad * 180) / Math.PI),
  };
}

/**
 * Widget Pengawasan Kamera AI Real-Time berbasis Google MediaPipe Vision:
 * 1. FaceLandmarker 3D (478 titik):
 *    - Deteksi akurat Wajah Ada / Hilang (kebal terhadap warna tembok!)
 *    - Deteksi Wajah Menoleh Kiri / Kanan (Yaw > 20°)
 *    - Deteksi Wajah Menunduk (Pitch > 15°)
 *    - Deteksi > 1 Wajah di depan kamera
 * 2. ObjectDetector (EfficientDet-Lite0):
 *    - Deteksi memegang HP (cell phone), Buku (book), Laptop/Layar lain, dll.
 * 3. Screenshot otomatis di latar belakang (html2canvas-pro) tanpa meminta izin ke mahasiswa.
 */
export default function CameraProctorWidget({
  active,
  onCameraReadyChange,
  onViolation,
  compact = true,
}: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const darkCheckCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [aiStatus, setAiStatus] = useState<"loading" | "ready" | "error">("loading");

  const [faceVisible, setFaceVisible] = useState<boolean>(true);
  const [poseLabel, setPoseLabel] = useState<string>("");
  const [alertState, setAlertState] = useState<{
    type: ProctorEvent | null;
    text: string;
  }>({ type: null, text: "Memuat AI Pengawas..." });

  const countersRef = useRef({
    faceMissing: 0,
    turnedOrDown: 0,
    objectHeld: 0,
    cameraCovered: 0,
    tick: 0,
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

  // 1. Inisialisasi Kamera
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
          track.onended = async () => {
            setCameraReady(false);
            setCameraError("Kamera dimatikan / terputus!");
            setAlertState({ type: "camera_off", text: "Kamera Dimatikan!" });
            onReadyRef.current?.(false, "Kamera dimatikan saat ujian.");
            const screen_snapshot = await captureLmsPageScreenshot();
            onViolationRef.current?.(
              "camera_off",
              "Kamera dimatikan atau terputus di tengah pengerjaan.",
              { screen_snapshot }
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

  // 2. Preload MediaPipe AI Models
  useEffect(() => {
    let cancelled = false;
    Promise.all([loadFaceLandmarker(), loadObjectDetector()])
      .then(() => {
        if (!cancelled) {
          setAiStatus("ready");
          setAlertState({ type: null, text: "AI Pengawas Aktif" });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAiStatus("error");
          setAlertState({ type: null, text: "Kamera Aktif (Mode Standar)" });
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // 3. Loop Deteksi AI Real-Time setiap 650ms (berjalan saat ujian aktif)
  useEffect(() => {
    if (!active || !cameraReady || aiStatus !== "ready") return;
    let cancelled = false;
    let lastTimestamp = 0;

    const triggerViolation = async (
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
        const screen_snapshot = await captureLmsPageScreenshot();
        if (!cancelled) {
          onViolationRef.current?.(event, detail, {
            webcam_snapshot,
            screen_snapshot,
          });
        }
      }
    };

    const interval = setInterval(async () => {
      if (cancelled) return;
      const video = videoRef.current;
      if (!video || video.readyState < 2 || video.videoWidth === 0) return;

      const nowMs = Math.max(performance.now(), lastTimestamp + 1);
      lastTimestamp = nowMs;
      countersRef.current.tick += 1;

      // A. Cek apakah kamera tertutup/gelap total
      const darkCanvas = darkCheckCanvasRef.current;
      if (darkCanvas) {
        darkCanvas.width = 32;
        darkCanvas.height = 24;
        const dctx = darkCanvas.getContext("2d", { willReadFrequently: true });
        if (dctx) {
          dctx.drawImage(video, 0, 0, 32, 24);
          const data = dctx.getImageData(0, 0, 32, 24).data;
          let sum = 0;
          let sumSq = 0;
          const total = 32 * 24;
          for (let i = 0; i < data.length; i += 4) {
            const l = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
            sum += l;
            sumSq += l * l;
          }
          const mean = sum / total;
          const variance = sumSq / total - mean * mean;
          if (variance < 18 || mean < 15) {
            setFaceVisible(false);
            countersRef.current.cameraCovered += 1;
            if (countersRef.current.cameraCovered >= 2) {
              await triggerViolation(
                "camera_off",
                "Lensa kamera terdeteksi tertutup atau terlalu gelap.",
                "Kamera Tertutup!"
              );
            }
            return;
          } else {
            countersRef.current.cameraCovered = 0;
          }
        }
      }

      try {
        const [faceLandmarker, objectDetector] = await Promise.all([
          loadFaceLandmarker(),
          loadObjectDetector(),
        ]);
        if (cancelled) return;

        // B. DETEKSI OBJEK (HP, Buku, Laptop Tambahan, >1 Orang) setiap 2 tick (~1.3 detik)
        if (countersRef.current.tick % 2 === 0) {
          const objRes = objectDetector.detectForVideo(video, nowMs);
          const detections = objRes.detections || [];
          const personCount = detections.filter((d) =>
            d.categories.some((c) => c.categoryName === "person" && c.score >= 0.45)
          ).length;

          let foundSuspicious: { label: string; score: number } | null = null;
          for (const det of detections) {
            for (const cat of det.categories) {
              const mapped = SUSPICIOUS_OBJECTS[cat.categoryName.toLowerCase()];
              if (mapped && cat.score >= 0.34) {
                foundSuspicious = { label: mapped, score: Math.round(cat.score * 100) };
                break;
              }
            }
            if (foundSuspicious) break;
          }

          if (foundSuspicious) {
            countersRef.current.objectHeld += 1;
            await triggerViolation(
              "phone_detected",
              `Terdeteksi memegang/menggunakan ${foundSuspicious.label} di depan kamera (akurasi AI ${foundSuspicious.score}%).`,
              `Terdeteksi ${foundSuspicious.label}!`
            );
            return;
          } else if (personCount > 1) {
            await triggerViolation(
              "phone_detected",
              `Terdeteksi ${personCount} orang di depan kamera (indikasi dibantu orang lain).`,
              `Terdeteksi ${personCount} Orang!`
            );
            return;
          } else {
            countersRef.current.objectHeld = 0;
          }
        }

        // C. DETEKSI WAJAH 3D (Wajah Ada/Hilang, >1 Wajah, Menoleh Kiri/Kanan, Menunduk)
        const faceRes = faceLandmarker.detectForVideo(video, nowMs + 1);
        const faces = faceRes.faceLandmarks || [];

        // 1. Parameter: WAJAH HARUS TETAP ADA DI LAYAR
        if (faces.length === 0) {
          setFaceVisible(false);
          setPoseLabel("No Face");
          countersRef.current.faceMissing += 1;
          if (countersRef.current.faceMissing >= 2) {
            await triggerViolation(
              "face_missing",
              "Wajah tidak terdeteksi di kamera! Parameter ujian mewajibkan wajah tetap terlihat di layar.",
              "Wajah Hilang dari Layar!"
            );
          } else {
            setAlertState({ type: "face_missing", text: "Wajah Tidak Terlihat..." });
          }
          return;
        }

        setFaceVisible(true);
        countersRef.current.faceMissing = 0;

        // 2. Parameter: >1 Wajah
        if (faces.length > 1) {
          setPoseLabel(`${faces.length} Wajah`);
          await triggerViolation(
            "phone_detected",
            `Terdeteksi ${faces.length} wajah di layar kamera!`,
            `Terdeteksi ${faces.length} Wajah!`
          );
          return;
        }

        // 3. Parameter: Wajah Menoleh (Yaw) & Menunduk (Pitch) dari Matrix 3D
        const mat = faceRes.facialTransformationMatrixes?.[0]?.data;
        if (mat && mat.length >= 16) {
          const { yaw, pitch } = extractHeadPoseDegrees(mat);
          setPoseLabel(`Yaw ${yaw}° · Pitch ${pitch}°`);

          const lookingSideways = Math.abs(yaw) >= 20;
          const lookingDown = pitch >= 15;
          const lookingUpFar = pitch <= -24;

          if (lookingSideways || lookingDown || lookingUpFar) {
            countersRef.current.turnedOrDown += 1;
            const reasonShort = lookingSideways
              ? yaw > 0
                ? "Menoleh ke Kanan!"
                : "Menoleh ke Kiri!"
              : lookingDown
              ? "Terdeteksi Menunduk!"
              : "Pandangan Keluar Layar!";

            if (countersRef.current.turnedOrDown >= 2) {
              const reasonDetail = lookingSideways
                ? `Wajah terdeteksi menoleh ke ${yaw > 0 ? "kanan" : "kiri"} (${Math.abs(yaw)}°) meninggalkan layar.`
                : lookingDown
                ? `Mahasiswa terdeteksi menunduk (${pitch}°, indikasi melihat HP/catatan).`
                : `Pandangan wajah mendongak keluar dari layar (${pitch}°).`;

              await triggerViolation("looking_down", reasonDetail, reasonShort);
            } else {
              setAlertState({ type: "looking_down", text: reasonShort });
            }
            return;
          }
        }

        countersRef.current.turnedOrDown = 0;
        setAlertState({ type: null, text: "Wajah Terdeteksi · Aman" });
      } catch {
        // ignore transient frame errors
      }
    }, 650);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [active, cameraReady, aiStatus]);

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
            Verifikasi Kamera Pengawas AI (Wajib Aktif)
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
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold ${
                aiStatus === "ready"
                  ? "bg-indigo-100 text-indigo-700"
                  : "bg-amber-100 text-amber-800"
              }`}
            >
              {aiStatus === "loading" && <Loader2 className="w-3 h-3 animate-spin" />}
              {aiStatus === "ready"
                ? "AI Wajah & Objek Siap"
                : aiStatus === "loading"
                ? "Memuat Model AI..."
                : "Mode Standar"}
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

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[10px] text-slate-600">
          <div className="bg-white rounded-lg border border-slate-200 px-2 py-1.5 text-center font-semibold">
            👤 Wajah Wajib di Layar
          </div>
          <div className="bg-white rounded-lg border border-slate-200 px-2 py-1.5 text-center font-semibold">
            ↔️ Deteksi Menoleh &amp; Menunduk
          </div>
          <div className="bg-white rounded-lg border border-slate-200 px-2 py-1.5 text-center font-semibold">
            📱 Deteksi Memegang HP / Buku
          </div>
          <div className="bg-white rounded-lg border border-slate-200 px-2 py-1.5 text-center font-semibold">
            📸 Auto-Screenshot Sistem LMS
          </div>
        </div>
        <canvas ref={darkCheckCanvasRef} className="hidden" />
      </div>
    );
  }

  return (
    <div
      className={`fixed bottom-3 left-3 z-40 w-48 sm:w-52 rounded-2xl overflow-hidden border-2 shadow-xl bg-slate-950 transition ${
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
        <div className="absolute top-1.5 left-1.5 right-1.5 flex items-center justify-between gap-1">
          <span
            className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-bold ${
              faceVisible
                ? "bg-emerald-600/90 text-white"
                : "bg-red-600/95 text-white animate-pulse"
            }`}
          >
            {faceVisible ? (
              <UserCheck className="w-2.5 h-2.5" />
            ) : (
              <UserX className="w-2.5 h-2.5" />
            )}
            {faceVisible ? "Wajah OK" : "No Face!"}
          </span>
          {poseLabel && (
            <span className="px-1.5 py-0.5 rounded bg-black/65 text-slate-200 text-[8px] font-mono">
              {poseLabel}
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
      <canvas ref={darkCheckCanvasRef} className="hidden" />
    </div>
  );
}
