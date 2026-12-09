"use client";

import { useEffect, useRef, useState } from "react";
import {
  ensureCameraStream,
  getActiveCameraStream,
  captureWebcamSnapshot,
  captureLmsPageScreenshot,
  stopAllProctorStreams,
} from "@/lib/proctorMedia";
import { loadYoloV8, detectObjectsYoloV8 } from "@/lib/yoloDetector";
import { extractFaceEmbedding } from "@/lib/faceVerify";
import {
  evaluateMultiAngleSimilarity,
  type FaceTrainingSamples,
} from "@/lib/faceMath";
import {
  Camera,
  CameraOff,
  AlertTriangle,
  ShieldCheck,
  UserCheck,
  UserX,
  Loader2,
  CheckCircle2,
  ArrowLeft,
  ArrowRight,
  ScanFace,
} from "lucide-react";

export type ProctorEvent =
  | "face_missing"
  | "face_mismatch"
  | "looking_down"
  | "phone_detected"
  | "camera_off";

interface Props {
  active: boolean;
  referenceEmbedding?: number[] | null;
  referenceSamples?: FaceTrainingSamples | null;
  onCameraReadyChange?: (ready: boolean, errorMsg?: string) => void;
  onCameraLiveChange?: (live: boolean, reason?: string) => void;
  onViolation?: (
    event: ProctorEvent,
    detail: string,
    snapshots?: { webcam_snapshot?: string; screen_snapshot?: string }
  ) => void;
  compact?: boolean;
}

// Cache hasil training multi-sudut sesi ini agar langsung dipakai saat transisi Pra-Mulai -> Ujian
let sessionTrainedSamples: FaceTrainingSamples | null = null;

// Singleton MediaPipe FaceLandmarker 3D (dimuat sekali saja di browser)
let faceLandmarkerPromise: Promise<import("@mediapipe/tasks-vision").FaceLandmarker> | null =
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
  referenceEmbedding,
  referenceSamples,
  onCameraReadyChange,
  onCameraLiveChange,
  onViolation,
  compact = true,
}: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const darkCheckCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [cameraReady, setCameraReady] = useState(false);
  const [cameraUserOff, setCameraUserOff] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [aiStatus, setAiStatus] = useState<"loading" | "ready" | "error">("loading");

  // State Kalibrasi Multi-Sudut Pra-Ujian (Depan -> Kiri -> Kanan -> Simpan ke Backend)
  const [calibStep, setCalibStep] = useState<"front" | "left" | "right" | "saving" | "done">(
    "front"
  );
  const [calibFeedback, setCalibFeedback] = useState<string>(
    "Hadapkan wajah lurus ke depan kamera..."
  );
  const [calibLiveYaw, setCalibLiveYaw] = useState<number>(0);
  const calibVectorsRef = useRef<{
    front: number[] | null;
    left: number[] | null;
    right: number[] | null;
    firstSideSign: number;
  }>({ front: null, left: null, right: null, firstSideSign: 0 });
  const savingTrainRef = useRef(false);
  const verifyBusyRef = useRef(false);

  const [faceVisible, setFaceVisible] = useState<boolean>(true);
  const [matchScore, setMatchScore] = useState<number | null>(null);
  const [poseLabel, setPoseLabel] = useState<string>("");
  const [alertState, setAlertState] = useState<{
    type: ProctorEvent | null;
    text: string;
  }>({ type: null, text: "Memuat AI Pengawas..." });

  const countersRef = useRef({
    faceMissing: 0,
    faceMismatch: 0,
    turnedOrDown: 0,
    objectHeld: 0,
    cameraCovered: 0,
    tick: 0,
    lastViolationAt: {} as Record<string, number>,
  });

  const onReadyRef = useRef(onCameraReadyChange);
  const onLiveRef = useRef(onCameraLiveChange);
  const onViolationRef = useRef(onViolation);
  useEffect(() => {
    onReadyRef.current = onCameraReadyChange;
  }, [onCameraReadyChange]);
  useEffect(() => {
    onLiveRef.current = onCameraLiveChange;
  }, [onCameraLiveChange]);
  useEffect(() => {
    onViolationRef.current = onViolation;
  }, [onViolation]);

  async function startCameraStream() {
    setCameraUserOff(false);
    setCameraError(null);
    try {
      const stream = await ensureCameraStream();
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
          onLiveRef.current?.(false, "Kamera dimatikan atau terputus di tengah pengerjaan.");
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
      onLiveRef.current?.(true);
      if (compact) {
        onReadyRef.current?.(true);
      }
    } catch (err) {
      const msg =
        err instanceof Error && err.name === "NotAllowedError"
          ? "Izin kamera ditolak! Anda WAJIB mengaktifkan kamera untuk mengerjakan."
          : err instanceof Error
          ? err.message
          : "Kamera tidak ditemukan atau sedang dipakai aplikasi lain.";
      setCameraError(msg);
      setCameraReady(false);
      onReadyRef.current?.(false, msg);
      onLiveRef.current?.(false, msg);
    }
  }

  function handleDisableCameraBeforeStart() {
    stopAllProctorStreams();
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraUserOff(true);
    setCameraReady(false);
    setCameraError("Kamera dinonaktifkan oleh Anda. Aktifkan kembali untuk memulai ujian.");
    calibVectorsRef.current = { front: null, left: null, right: null, firstSideSign: 0 };
    savingTrainRef.current = false;
    setCalibStep("front");
    setCalibFeedback("Aktifkan kamera untuk mengambil data training wajah...");
    onReadyRef.current?.(false, "Aktifkan Kamera Terlebih Dahulu untuk Memulai");
  }

  // 1. Inisialisasi Kamera otomatis saat mount
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!cancelled) {
        await startCameraStream();
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compact]);

  // Pantau status track kamera setiap 1 detik saat mode ujian aktif (untuk auto-pause jika kamera OFF / re-attach jika dinyalakan kembali)
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => {
      const stream = getActiveCameraStream();
      const track = stream?.getVideoTracks()[0];
      const isLive = !!track && track.readyState === "live" && track.enabled;
      if (!isLive) {
        if (cameraReady) {
          setCameraReady(false);
          setAlertState({ type: "camera_off", text: "Kamera Nonaktif!" });
          onLiveRef.current?.(false, "Kamera dimatikan / terputus. Ujian dijeda otomatis.");
        }
      } else {
        if (videoRef.current && videoRef.current.srcObject !== stream) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
        if (!cameraReady) {
          setCameraReady(true);
          onLiveRef.current?.(true);
        }
      }
    }, 1000);
    return () => clearInterval(t);
  }, [active, cameraReady]);

  // 2. Preload MediaPipe FaceLandmarker 3D + YOLOv8n ONNX
  const yoloBusyRef = useRef(false);
  useEffect(() => {
    let cancelled = false;
    Promise.all([loadFaceLandmarker(), loadYoloV8()])
      .then(() => {
        if (!cancelled) {
          setAiStatus("ready");
          setAlertState({ type: null, text: "AI 3D + YOLOv8n Aktif" });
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

  // Helper simpan data training ke backend (di luar cleanup useEffect agar tidak pernah ter-cancel!)
  async function saveTrainingSamplesToBackend(
    front: number[],
    left: number[],
    right: number[]
  ) {
    if (savingTrainRef.current) return;
    savingTrainRef.current = true;
    setCalibStep("saving");
    setCalibFeedback("Menyimpan data training 3 sudut ke backend...");
    onReadyRef.current?.(false, "Menyimpan Data Training Wajah...");

    try {
      const resp = await fetch("/api/proctor/face-train", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ front, left, right }),
      });
      const data = await resp.json();
      sessionTrainedSamples = data.trainingSamples || {
        uploaded: referenceEmbedding || null,
        front,
        left,
        right,
      };
      setCalibStep("done");
      setCalibFeedback(
        data.message || "Data training wajah siap! Deteksi aktif saat ujian dimulai."
      );
      onReadyRef.current?.(true, "");
    } catch {
      sessionTrainedSamples = {
        uploaded: referenceEmbedding || null,
        front,
        left,
        right,
      };
      setCalibStep("done");
      setCalibFeedback("Data training 3 sudut siap! Deteksi aktif saat ujian dimulai.");
      onReadyRef.current?.(true, "");
    } finally {
      savingTrainRef.current = false;
    }
  }

  // Beri tahu parent status loading tombol Mulai saat memuat AI / mengambil data training
  useEffect(() => {
    if (compact) return;
    if (!cameraReady) {
      onReadyRef.current?.(false, "Aktifkan Kamera Terlebih Dahulu untuk Memulai");
    } else if (aiStatus === "loading") {
      onReadyRef.current?.(false, "Memuat Model AI Pengawas...");
    } else if (calibStep === "front") {
      onReadyRef.current?.(false, "Pengambilan Data Training (1/3: Hadap Depan)...");
    } else if (calibStep === "left") {
      onReadyRef.current?.(false, "Pengambilan Data Training (2/3: Toleh Kiri)...");
    } else if (calibStep === "right") {
      onReadyRef.current?.(false, "Pengambilan Data Training (3/3: Toleh Kanan)...");
    } else if (calibStep === "saving") {
      onReadyRef.current?.(false, "Menyimpan Data Training Wajah...");
    }
  }, [compact, cameraReady, aiStatus, calibStep]);

  // 2b. Loop Pengambilan Data Training Wajah Pra-Ujian (Depan -> Kiri -> Kanan)
  // Tanpa deteksi kemiripan di sini — hanya pengambilan 3 sudut untuk data training backend.
  useEffect(() => {
    if (
      compact ||
      !cameraReady ||
      aiStatus !== "ready" ||
      calibStep === "done" ||
      calibStep === "saving"
    ) {
      return;
    }

    let cancelled = false;
    let lastTs = 0;

    const interval = setInterval(async () => {
      if (cancelled || savingTrainRef.current) return;
      const video = videoRef.current;
      if (!video || video.readyState < 2 || video.videoWidth === 0) return;

      try {
        const landmarker = await loadFaceLandmarker();
        const ts = Math.max(performance.now(), lastTs + 1);
        lastTs = ts;
        const res = landmarker.detectForVideo(video, ts);
        const faces = res.faceLandmarks || [];
        if (faces.length !== 1) {
          setCalibFeedback(
            faces.length === 0
              ? "Posisikan wajah Anda di tengah kamera..."
              : "Pastikan hanya 1 wajah yang terlihat di kamera!"
          );
          return;
        }

        const mat = res.facialTransformationMatrixes?.[0]?.data;
        if (!mat || mat.length < 16) return;
        const { yaw } = extractHeadPoseDegrees(mat);
        setCalibLiveYaw(yaw);
        const emb = extractFaceEmbedding(faces[0]);
        if (!emb) return;

        if (calibStep === "front") {
          if (Math.abs(yaw) <= 12) {
            calibVectorsRef.current.front = emb;
            setCalibStep("left");
            setCalibFeedback("Bagus! Sekarang tolehkan wajah ke KIRI ←");
          } else {
            setCalibFeedback("Hadapkan wajah lurus ke depan kamera...");
          }
        } else if (calibStep === "left") {
          if (Math.abs(yaw) >= 14) {
            calibVectorsRef.current.left = emb;
            calibVectorsRef.current.firstSideSign = yaw >= 0 ? 1 : -1;
            setCalibStep("right");
            setCalibFeedback("Terekam! Sekarang tolehkan wajah ke KANAN →");
          } else {
            setCalibFeedback("Tolehkan wajah sedikit ke KIRI ← (hingga >14°)");
          }
        } else if (calibStep === "right") {
          const oppSide =
            calibVectorsRef.current.firstSideSign !== 0
              ? yaw * calibVectorsRef.current.firstSideSign < 0 && Math.abs(yaw) >= 14
              : Math.abs(yaw) >= 14;

          if (oppSide && calibVectorsRef.current.front && calibVectorsRef.current.left) {
            calibVectorsRef.current.right = emb;
            clearInterval(interval);
            void saveTrainingSamplesToBackend(
              calibVectorsRef.current.front,
              calibVectorsRef.current.left,
              emb
            );
          } else {
            setCalibFeedback("Tolehkan wajah ke arah berlawanan (KANAN → hingga >14°)");
          }
        }
      } catch {
        // ignore transient frame error
      }
    }, 350);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compact, cameraReady, aiStatus, calibStep]);

  // Jika model AI gagal dimuat (fallback), tetap izinkan mulai setelah kamera aktif
  useEffect(() => {
    if (!compact && cameraReady && aiStatus === "error") {
      setCalibStep("done");
      onReadyRef.current?.(true);
    }
  }, [compact, cameraReady, aiStatus]);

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
              onLiveRef.current?.(
                false,
                "Lensa kamera terdeteksi tertutup atau terlalu gelap. Buka kamera untuk melanjutkan ujian."
              );
              await triggerViolation(
                "camera_off",
                "Lensa kamera terdeteksi tertutup atau terlalu gelap.",
                "Kamera Tertutup!"
              );
            }
            return;
          } else {
            if (countersRef.current.cameraCovered >= 2) {
              onLiveRef.current?.(true);
            }
            countersRef.current.cameraCovered = 0;
          }
        }
      }

      try {
        const faceLandmarker = await loadFaceLandmarker();
        if (cancelled) return;

        // B. DETEKSI SMARTPHONE, BUKU, LAPTOP & >1 ORANG dengan YOLOv8n ONNX (non-blocking)
        if (countersRef.current.tick % 2 === 0 && !yoloBusyRef.current) {
          yoloBusyRef.current = true;
          detectObjectsYoloV8(video)
            .then(async (yoloRes) => {
              if (cancelled) return;
              if (yoloRes.suspicious) {
                countersRef.current.objectHeld += 1;
                await triggerViolation(
                  "phone_detected",
                  `YOLOv8n mendeteksi ${yoloRes.suspicious.label} (${yoloRes.suspicious.className} · akurasi ${yoloRes.suspicious.score}%) di depan kamera!`,
                  `Terdeteksi ${yoloRes.suspicious.label}!`
                );
              } else if (yoloRes.personCount > 1) {
                await triggerViolation(
                  "phone_detected",
                  `YOLOv8n mendeteksi ${yoloRes.personCount} orang di depan kamera (indikasi dibantu orang lain).`,
                  `Terdeteksi ${yoloRes.personCount} Orang!`
                );
              } else {
                countersRef.current.objectHeld = 0;
              }
            })
            .catch(() => {})
            .finally(() => {
              yoloBusyRef.current = false;
            });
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

        // 4. Parameter: VERIFIKASI IDENTITAS WAJAH MULTI-SUDUT (FOTO UPLOAD + DEPAN/KIRI/KANAN + BACKEND)
        const combinedSamples: FaceTrainingSamples | null =
          sessionTrainedSamples ||
          referenceSamples ||
          (referenceEmbedding && referenceEmbedding.length >= 10
            ? { uploaded: referenceEmbedding }
            : null);

        if (combinedSamples) {
          const liveEmb = extractFaceEmbedding(faces[0]);
          if (liveEmb) {
            const localEval = evaluateMultiAngleSimilarity(combinedSamples, liveEmb);
            let sim = localEval.similarity;

            // Verifikasi periodik ke Backend API /api/proctor/face-verify setiap ~5 detik
            if (countersRef.current.tick % 8 === 0 && !verifyBusyRef.current) {
              verifyBusyRef.current = true;
              fetch("/api/proctor/face-verify", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ embedding: liveEmb }),
              })
                .then((r) => r.json())
                .then((d) => {
                  if (!cancelled && typeof d.similarity === "number") {
                    setMatchScore(d.similarity);
                  }
                })
                .catch(() => {})
                .finally(() => {
                  verifyBusyRef.current = false;
                });
            }

            setMatchScore(sim);
            if (sim < 68) {
              countersRef.current.faceMismatch += 1;
              if (countersRef.current.faceMismatch >= 3) {
                await triggerViolation(
                  "face_mismatch",
                  `Wajah tidak cocok dengan data training backend (foto profil + kalibrasi depan/kiri/kanan · kemiripan ${sim}%) — indikasi orang lain / joki!`,
                  `Wajah Tidak Cocok (${sim}%)!`
                );
              } else {
                setAlertState({ type: "face_mismatch", text: `Memverifikasi wajah (${sim}%)...` });
              }
              return;
            } else {
              countersRef.current.faceMismatch = 0;
            }
          }
        }

        setAlertState({
          type: null,
          text:
            matchScore !== null
              ? `Wajah Cocok (${matchScore}%) · Aman`
              : "Wajah Terdeteksi · Aman",
        });
      } catch {
        // ignore transient frame errors
      }
    }, 650);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [active, cameraReady, aiStatus, referenceEmbedding, referenceSamples, matchScore]);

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
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                if (cameraReady) {
                  handleDisableCameraBeforeStart();
                } else {
                  startCameraStream();
                }
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition ${
                cameraReady
                  ? "bg-red-50 hover:bg-red-100 text-red-700 border border-red-200"
                  : "bg-emerald-600 hover:bg-emerald-700 text-white"
              }`}
            >
              {cameraReady ? (
                <>
                  <CameraOff className="w-3.5 h-3.5" /> Nonaktifkan Kamera
                </>
              ) : (
                <>
                  <Camera className="w-3.5 h-3.5" /> Aktifkan Kamera
                </>
              )}
            </button>
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                cameraReady
                  ? "bg-emerald-100 text-emerald-700"
                  : "bg-red-100 text-red-700"
              }`}
            >
              {cameraReady ? "Kamera ON" : cameraUserOff ? "Kamera Dimatikan" : "Kamera OFF"}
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
                ? "AI 3D + YOLOv8n Siap"
                : aiStatus === "loading"
                ? "Memuat AI & YOLOv8n..."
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
          {cameraReady && aiStatus === "ready" && calibStep !== "done" && (
            <div className="absolute bottom-2 inset-x-2 bg-slate-950/85 text-white rounded-lg px-2.5 py-1.5 text-[11px] font-bold flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5">
                {calibStep === "left" ? (
                  <ArrowLeft className="w-3.5 h-3.5 text-amber-400 animate-pulse" />
                ) : calibStep === "right" ? (
                  <ArrowRight className="w-3.5 h-3.5 text-amber-400 animate-pulse" />
                ) : (
                  <ScanFace className="w-3.5 h-3.5 text-emerald-400" />
                )}
                {calibFeedback}
              </span>
              <span className="font-mono text-[10px] text-slate-300 shrink-0">
                {calibLiveYaw}°
              </span>
            </div>
          )}
          {!cameraReady && (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center text-white bg-slate-900/90">
              <CameraOff className="w-8 h-8 text-red-400 mb-2" />
              <p className="text-xs font-semibold">
                {cameraError || "Meminta izin akses kamera..."}
              </p>
            </div>
          )}
        </div>

        {/* Progres Kalibrasi Training 3 Sudut (Depan, Kiri, Kanan) + Foto Upload */}
        {cameraReady && (
          <div className="space-y-2">
            <div className="grid grid-cols-3 gap-2 text-[11px] font-semibold">
              {[
                { key: "front", label: "1. Hadap Depan", done: !!calibVectorsRef.current.front },
                { key: "left", label: "2. Toleh Kiri ←", done: !!calibVectorsRef.current.left },
                { key: "right", label: "3. Toleh Kanan →", done: !!calibVectorsRef.current.right },
              ].map((s) => (
                <div
                  key={s.key}
                  className={`px-2.5 py-1.5 rounded-lg border text-center flex items-center justify-center gap-1 ${
                    s.done
                      ? "bg-emerald-50 border-emerald-300 text-emerald-800"
                      : calibStep === s.key
                      ? "bg-indigo-50 border-indigo-400 text-indigo-800 ring-1 ring-indigo-300"
                      : "bg-white border-slate-200 text-slate-400"
                  }`}
                >
                  {s.done && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                  {s.label}
                </div>
              ))}
            </div>
            {calibStep === "done" && (
              <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center justify-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{calibFeedback}</span>
              </div>
            )}
          </div>
        )}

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
