/**
 * Pure math helper (server + client) untuk menghitung kemiripan 3D Face Embedding
 * menggunakan gabungan data training multi-sudut (foto upload + depan + kiri + kanan).
 */

export interface FaceTrainingSamples {
  uploaded?: number[] | null;
  front?: number[] | null;
  left?: number[] | null;
  right?: number[] | null;
  trained_at?: string;
}

export function computeEmbeddingSimilarity(
  refEmbedding: number[],
  liveEmbedding: number[]
): number {
  if (
    !Array.isArray(refEmbedding) ||
    !Array.isArray(liveEmbedding) ||
    refEmbedding.length !== liveEmbedding.length ||
    refEmbedding.length < 10
  ) {
    return 100;
  }

  let totalRelDiff = 0;
  let validTerms = 0;
  for (let i = 1; i < refEmbedding.length; i++) {
    const r = Number(refEmbedding[i]);
    const l = Number(liveEmbedding[i]);
    if (!Number.isFinite(r) || !Number.isFinite(l)) continue;
    const denom = Math.max(0.05, (r + l) / 2);
    totalRelDiff += Math.abs(r - l) / denom;
    validTerms++;
  }

  const meanRelError = validTerms > 0 ? totalRelDiff / validTerms : 0;
  return Math.max(0, Math.min(100, Math.round((1 - meanRelError * 1.85) * 100)));
}

/**
 * Evaluasi kemiripan wajah live terhadap SELURUH data training (foto upload + depan + kiri + kanan).
 * Menggabungkan skor terbaik dari sudut kalibrasi ujian + skor terhadap foto profil yang diupload.
 */
export function evaluateMultiAngleSimilarity(
  samples: FaceTrainingSamples | null | undefined,
  liveEmbedding: number[]
): {
  similarity: number;
  bestSource: "uploaded" | "front" | "left" | "right" | "none";
  photoSimilarity: number | null;
  liveAngleSimilarity: number | null;
} {
  if (!samples) {
    return {
      similarity: 100,
      bestSource: "none",
      photoSimilarity: null,
      liveAngleSimilarity: null,
    };
  }

  const entries: { key: "uploaded" | "front" | "left" | "right"; vec: number[] }[] = [];
  if (Array.isArray(samples.uploaded) && samples.uploaded.length >= 10) {
    entries.push({ key: "uploaded", vec: samples.uploaded });
  }
  if (Array.isArray(samples.front) && samples.front.length >= 10) {
    entries.push({ key: "front", vec: samples.front });
  }
  if (Array.isArray(samples.left) && samples.left.length >= 10) {
    entries.push({ key: "left", vec: samples.left });
  }
  if (Array.isArray(samples.right) && samples.right.length >= 10) {
    entries.push({ key: "right", vec: samples.right });
  }

  if (entries.length === 0) {
    return {
      similarity: 100,
      bestSource: "none",
      photoSimilarity: null,
      liveAngleSimilarity: null,
    };
  }

  let bestScore = -1;
  let bestSource: "uploaded" | "front" | "left" | "right" = entries[0].key;
  let photoSim: number | null = null;
  let bestLiveAngleSim: number | null = null;

  for (const item of entries) {
    const sc = computeEmbeddingSimilarity(item.vec, liveEmbedding);
    if (item.key === "uploaded") {
      photoSim = sc;
    } else {
      bestLiveAngleSim = bestLiveAngleSim === null ? sc : Math.max(bestLiveAngleSim, sc);
    }
    if (sc > bestScore) {
      bestScore = sc;
      bestSource = item.key;
    }
  }

  // Jika keduanya ada (foto upload + kalibrasi depan/kiri/kanan), gabungkan bobot 60% sudut kalibrasi + 40% foto upload
  let combined = bestScore;
  if (photoSim !== null && bestLiveAngleSim !== null) {
    combined = Math.round(bestLiveAngleSim * 0.6 + photoSim * 0.4);
  }

  return {
    similarity: combined,
    bestSource,
    photoSimilarity: photoSim,
    liveAngleSimilarity: bestLiveAngleSim,
  };
}
