"use client";

/**
 * Real-time YOLOv8n (ONNX WebAssembly) Object Detector untuk pengawasan ujian LMS.
 * Teruji mendeteksi Smartphone (class 67: cell phone), Buku (73: book), Laptop (63),
 * Perangkat Elektronik (65: remote), dan jumlah orang (0: person) langsung di browser.
 */

export interface YoloDetectionResult {
  suspicious: {
    className: string;
    label: string;
    score: number;
  } | null;
  personCount: number;
}

interface BoxCandidate {
  classId: number;
  score: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

const TARGET_CLASSES: Record<
  number,
  { className: string; label: string; threshold: number; isSuspicious: boolean }
> = {
  0: { className: "person", label: "Orang", threshold: 0.48, isSuspicious: false },
  63: { className: "laptop", label: "Laptop Tambahan", threshold: 0.38, isSuspicious: true },
  65: { className: "remote", label: "Perangkat Elektronik / HP", threshold: 0.30, isSuspicious: true },
  67: { className: "cell phone", label: "Smartphone / HP", threshold: 0.24, isSuspicious: true },
  73: { className: "book", label: "Buku / Catatan", threshold: 0.30, isSuspicious: true },
};

const TARGET_CLASS_IDS = Object.keys(TARGET_CLASSES).map(Number);

let sessionPromise: Promise<import("onnxruntime-web").InferenceSession> | null = null;
let letterboxCanvas: HTMLCanvasElement | null = null;
let inputBuffer: Float32Array | null = null;

export async function loadYoloV8(): Promise<import("onnxruntime-web").InferenceSession> {
  if (!sessionPromise) {
    sessionPromise = (async () => {
      const ort = await import("onnxruntime-web");
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.wasmPaths =
        "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/";
      return ort.InferenceSession.create("/models/yolov8n.onnx", {
        executionProviders: ["wasm"],
      });
    })();
  }
  return sessionPromise;
}

function computeIoU(a: BoxCandidate, b: BoxCandidate): number {
  const ix1 = Math.max(a.x1, b.x1);
  const iy1 = Math.max(a.y1, b.y1);
  const ix2 = Math.min(a.x2, b.x2);
  const iy2 = Math.min(a.y2, b.y2);
  const inter = Math.max(0, ix2 - ix1) * Math.max(0, iy2 - iy1);
  if (inter <= 0) return 0;
  const areaA = (a.x2 - a.x1) * (a.y2 - a.y1);
  const areaB = (b.x2 - b.x1) * (b.y2 - b.y1);
  return inter / (areaA + areaB - inter);
}

function nmsByClass(candidates: BoxCandidate[], iouThreshold = 0.45): BoxCandidate[] {
  const sorted = [...candidates].sort((a, b) => b.score - a.score);
  const kept: BoxCandidate[] = [];
  for (const cand of sorted) {
    const overlaps = kept.some(
      (k) => k.classId === cand.classId && computeIoU(k, cand) > iouThreshold
    );
    if (!overlaps) kept.push(cand);
  }
  return kept;
}

/**
 * Menjalankan inferensi YOLOv8n (640x640 letterbox) pada frame video webcam.
 */
export async function detectObjectsYoloV8(
  video: HTMLVideoElement
): Promise<YoloDetectionResult> {
  if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
    return { suspicious: null, personCount: 0 };
  }

  const [ort, session] = await Promise.all([
    import("onnxruntime-web"),
    loadYoloV8(),
  ]);

  const SIZE = 640;
  if (!letterboxCanvas) {
    letterboxCanvas = document.createElement("canvas");
    letterboxCanvas.width = SIZE;
    letterboxCanvas.height = SIZE;
  }
  const ctx = letterboxCanvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return { suspicious: null, personCount: 0 };

  // Letterbox resize (padding abu-abu 114,114,114 standar YOLOv8)
  ctx.fillStyle = "rgb(114, 114, 114)";
  ctx.fillRect(0, 0, SIZE, SIZE);
  const scale = Math.min(SIZE / video.videoWidth, SIZE / video.videoHeight);
  const nw = Math.round(video.videoWidth * scale);
  const nh = Math.round(video.videoHeight * scale);
  const ox = Math.floor((SIZE - nw) / 2);
  const oy = Math.floor((SIZE - nh) / 2);
  ctx.drawImage(video, ox, oy, nw, nh);

  const imgData = ctx.getImageData(0, 0, SIZE, SIZE).data;
  const pixelCount = SIZE * SIZE;
  if (!inputBuffer) {
    inputBuffer = new Float32Array(3 * pixelCount);
  }

  // Konversi RGBA -> planar RGB float32 [1, 3, 640, 640] ternormalisasi 0..1
  for (let i = 0; i < pixelCount; i++) {
    const j = i * 4;
    inputBuffer[i] = imgData[j] / 255;
    inputBuffer[pixelCount + i] = imgData[j + 1] / 255;
    inputBuffer[2 * pixelCount + i] = imgData[j + 2] / 255;
  }

  const tensor = new ort.Tensor("float32", inputBuffer, [1, 3, SIZE, SIZE]);
  const outputMap = await session.run({ [session.inputNames[0]]: tensor });
  const output = outputMap[session.outputNames[0]];
  const data = output.data as Float32Array;
  const anchors = output.dims[2] || 8400; // [1, 84, 8400]

  const candidates: BoxCandidate[] = [];
  for (let a = 0; a < anchors; a++) {
    for (const classId of TARGET_CLASS_IDS) {
      const score = data[(4 + classId) * anchors + a];
      const meta = TARGET_CLASSES[classId];
      if (score >= meta.threshold) {
        const cx = data[0 * anchors + a];
        const cy = data[1 * anchors + a];
        const w = data[2 * anchors + a];
        const h = data[3 * anchors + a];
        candidates.push({
          classId,
          score,
          x1: cx - w / 2,
          y1: cy - h / 2,
          x2: cx + w / 2,
          y2: cy + h / 2,
        });
      }
    }
  }

  const finalBoxes = nmsByClass(candidates, 0.45);
  const personCount = finalBoxes.filter((b) => b.classId === 0).length;

  // Prioritaskan cell phone, lalu objek mencurigakan lain dengan skor tertinggi
  const suspiciousBoxes = finalBoxes
    .filter((b) => TARGET_CLASSES[b.classId]?.isSuspicious)
    .sort((a, b) => {
      if (a.classId === 67 && b.classId !== 67) return -1;
      if (b.classId === 67 && a.classId !== 67) return 1;
      return b.score - a.score;
    });

  if (suspiciousBoxes.length > 0) {
    const top = suspiciousBoxes[0];
    const meta = TARGET_CLASSES[top.classId];
    return {
      suspicious: {
        className: meta.className,
        label: meta.label,
        score: Math.round(top.score * 100),
      },
      personCount,
    };
  }

  return { suspicious: null, personCount };
}
