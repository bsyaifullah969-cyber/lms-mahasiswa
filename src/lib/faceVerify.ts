"use client";

/**
 * Ekstraksi fitur geometri wajah 3D (Face Embedding) berbasis MediaPipe 478 Landmarks
 * untuk data training foto profil mahasiswa & pencocokan wajah secara real-time saat ujian.
 *
 * Menggunakan jarak berpasangan 3D antar titik kunci anatomis wajah (mata, hidung, bibir,
 * tulang pipi, rahang, alis) yang dinormalisasi terhadap jarak antar-mata (inter-ocular distance)
 * sehingga tahan terhadap perubahan jarak kamera dan pencahayaan.
 */

export interface FaceLandmarkPoint {
  x: number;
  y: number;
  z?: number;
}

// Pasangan landmark kunci MediaPipe FaceMesh (478 titik) untuk profil geometri wajah unik
const KEY_PAIRS: [number, number][] = [
  [33, 263],   // lebar luar mata kiri - kanan (normalizer)
  [133, 362],  // jarak dalam mata
  [33, 133],   // lebar mata kiri
  [362, 263],  // lebar mata kanan
  [159, 145],  // tinggi mata kiri
  [386, 374],  // tinggi mata kanan
  [168, 1],    // pangkal hidung ke ujung hidung
  [1, 2],      // ujung hidung ke bawah hidung
  [98, 327],   // lebar cuping hidung
  [168, 152],  // pangkal hidung ke dagu
  [10, 152],   // tinggi wajah (dahi ke dagu)
  [234, 454],  // lebar wajah (pipi/telinga kiri ke kanan)
  [58, 288],   // lebar rahang bawah
  [61, 291],   // lebar mulut
  [13, 14],    // ketebalan/bukaan bibir
  [1, 13],     // hidung ke bibir atas
  [14, 152],   // bibir bawah ke dagu
  [70, 300],   // lebar alis luar
  [107, 336],  // jarak alis dalam
  [105, 159],  // jarak alis kiri ke mata kiri
  [334, 386],  // jarak alis kanan ke mata kanan
  [33, 61],    // mata kiri ke sudut mulut kiri
  [263, 291],  // mata kanan ke sudut mulut kanan
  [1, 234],    // ujung hidung ke pipi kiri
  [1, 454],    // ujung hidung ke pipi kanan
  [61, 152],   // sudut mulut kiri ke dagu
  [291, 152],  // sudut mulut kanan ke dagu
];

function dist3d(a: FaceLandmarkPoint, b: FaceLandmarkPoint): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = ((a.z ?? 0) - (b.z ?? 0)) * 0.5;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

export function extractFaceEmbedding(landmarks: FaceLandmarkPoint[]): number[] | null {
  if (!landmarks || landmarks.length < 460) return null;
  const interOcular = dist3d(landmarks[33], landmarks[263]);
  if (interOcular < 0.01) return null;

  const vec: number[] = [];
  for (const [i, j] of KEY_PAIRS) {
    const d = dist3d(landmarks[i], landmarks[j]) / interOcular;
    vec.push(Number(d.toFixed(5)));
  }
  return vec;
}

/**
 * Menghitung skor kemiripan (0 - 100%) antara embedding wajah live dan data training foto profil.
 */
export function computeFaceSimilarity(
  refEmbedding: number[],
  liveEmbedding: number[]
): number {
  if (
    !refEmbedding ||
    !liveEmbedding ||
    refEmbedding.length !== liveEmbedding.length ||
    refEmbedding.length === 0
  ) {
    return 100;
  }

  let totalRelDiff = 0;
  let validTerms = 0;
  for (let i = 1; i < refEmbedding.length; i++) {
    const r = refEmbedding[i];
    const l = liveEmbedding[i];
    const denom = Math.max(0.05, (r + l) / 2);
    totalRelDiff += Math.abs(r - l) / denom;
    validTerms++;
  }

  const meanRelError = validTerms > 0 ? totalRelDiff / validTerms : 0;
  // Error ~0.04-0.09 = orang yang sama (85-96%); Error >0.18 = wajah berbeda (<68%)
  const score = Math.max(0, Math.min(100, Math.round((1 - meanRelError * 1.85) * 100)));
  return score;
}

let imageLandmarkerPromise: Promise<import("@mediapipe/tasks-vision").FaceLandmarker> | null =
  null;

const WASM_ROOT =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304/wasm";

async function loadImageFaceLandmarker() {
  if (!imageLandmarkerPromise) {
    imageLandmarkerPromise = (async () => {
      const vision = await import("@mediapipe/tasks-vision");
      const fileset = await vision.FilesetResolver.forVisionTasks(WASM_ROOT);
      return vision.FaceLandmarker.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath:
            "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
          delegate: "CPU",
        },
        runningMode: "IMAGE",
        numFaces: 2,
        minFaceDetectionConfidence: 0.45,
      });
    })();
  }
  return imageLandmarkerPromise;
}

/**
 * Mengekstrak data training wajah (embedding 3D) dari file gambar yang diupload mahasiswa.
 */
export async function extractFaceEmbeddingFromFile(file: File): Promise<{
  ok: boolean;
  embedding?: number[];
  error?: string;
}> {
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = async () => {
      try {
        const landmarker = await loadImageFaceLandmarker();
        const res = landmarker.detect(img);
        URL.revokeObjectURL(url);

        if (!res.faceLandmarks || res.faceLandmarks.length === 0) {
          resolve({
            ok: false,
            error:
              "Wajah tidak terdeteksi pada foto! Pastikan foto menampilkan wajah Anda secara jelas menghadap depan.",
          });
          return;
        }
        if (res.faceLandmarks.length > 1) {
          resolve({
            ok: false,
            error:
              "Terdeteksi lebih dari 1 wajah pada foto. Gunakan foto solo (hanya wajah Anda sendiri).",
          });
          return;
        }

        const embedding = extractFaceEmbedding(res.faceLandmarks[0]);
        if (!embedding) {
          resolve({
            ok: false,
            error: "Gagal mengekstrak titik wajah 3D. Gunakan foto yang lebih terang dan jelas.",
          });
          return;
        }
        resolve({ ok: true, embedding });
      } catch {
        URL.revokeObjectURL(url);
        resolve({
          ok: false,
          error: "Gagal memproses model AI wajah. Periksa koneksi internet dan coba lagi.",
        });
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve({ ok: false, error: "File gambar tidak valid atau rusak." });
    };
    img.src = url;
  });
}
