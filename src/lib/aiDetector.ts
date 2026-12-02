export interface AiDetectionResult {
  score: number; // 0 - 100
  level: "low" | "medium" | "high";
  label: string;
  reasons: string[];
}

const AI_PHRASES_ID = [
  "secara keseluruhan",
  "penting untuk dicatat",
  "perlu dicatat bahwa",
  "dalam konteks ini",
  "berikut adalah beberapa",
  "dapat disimpulkan bahwa",
  "dengan demikian",
  "kesimpulannya,",
  "di sisi lain,",
  "selain itu,",
  "oleh karena itu,",
  "tidak hanya itu,",
  "hal ini mencakup",
  "memainkan peran penting",
  "sangat penting dalam",
  "secara signifikan",
  "berbagai aspek",
  "memberikan pemahaman yang mendalam",
  "secara efektif dan efisien",
  "sebagai contoh,",
];

const AI_PHRASES_EN = [
  "in conclusion",
  "it is important to note",
  "furthermore,",
  "moreover,",
  "in summary",
  "delve into",
  "plays a crucial role",
  "comprehensive overview",
  "on the other hand",
  "here are some",
];

/**
 * Menganalisis teks jawaban uraian (Essay) berdasarkan indikator stilometri
 * dan pola penulisan khas LLM (ChatGPT, Gemini, Claude) dalam Bahasa Indonesia & Inggris.
 */
export function detectAiEssay(
  text: string | null | undefined,
  extraSignals?: { pasteBlockedCount?: number; tabSwitchCount?: number }
): AiDetectionResult {
  const clean = (text || "").trim();
  if (clean.length < 30) {
    return {
      score: 0,
      level: "low",
      label: "Teks terlalu singkat untuk dianalisis",
      reasons: [],
    };
  }

  let score = 0;
  const reasons: string[] = [];
  const lower = clean.toLowerCase();

  // 1. Markdown formatting khas salinan LLM (**bold**, ### heading, - **label**:)
  const boldMatches = clean.match(/\*\*[^*]{2,60}\*\*/g) || [];
  if (boldMatches.length >= 2) {
    score += 28;
    reasons.push(`Format markdown bold khas AI terdeteksi (${boldMatches.length}x)`);
  }

  const structuredBulletMatches =
    clean.match(/(?:^|\n)\s*(?:[-*•]|\d+\.)\s+[A-Z][^:\n]{2,45}:\s+/g) || [];
  if (structuredBulletMatches.length >= 2) {
    score += 24;
    reasons.push(
      `Pola daftar berpoin "Label: Penjelasan" khas LLM (${structuredBulletMatches.length} item)`
    );
  }

  // 2. Frasa transisi & klise khas AI (ID & EN)
  const matchedPhrases = [...AI_PHRASES_ID, ...AI_PHRASES_EN].filter((p) =>
    lower.includes(p)
  );
  if (matchedPhrases.length >= 3) {
    score += 25;
    reasons.push(
      `Banyak frasa transisi formal khas AI (${matchedPhrases.slice(0, 3).join(", ")})`
    );
  } else if (matchedPhrases.length >= 1) {
    score += matchedPhrases.length * 7;
    reasons.push(`Frasa transisi formal terdeteksi (${matchedPhrases.join(", ")})`);
  }

  // 3. Analisis panjang & keseragaman kalimat (burstiness rendah = ciri AI)
  const sentences = clean
    .split(/[.!?]+/)
    .map((s) => s.trim())
    .filter((s) => s.split(/\s+/).length >= 4);

  if (sentences.length >= 4) {
    const lengths = sentences.map((s) => s.split(/\s+/).length);
    const mean = lengths.reduce((a, b) => a + b, 0) / lengths.length;
    const variance =
      lengths.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / lengths.length;
    const stdDev = Math.sqrt(variance);
    const cv = mean > 0 ? stdDev / mean : 1; // coefficient of variation

    if (mean >= 12 && cv < 0.28) {
      score += 18;
      reasons.push(
        `Panjang kalimat sangat seragam (rata-rata ${Math.round(mean)} kata, variasi rendah)`
      );
    }
  }

  // 4. Struktur paragraf panjang dan rapi tanpa kesalahan tanda baca sama sekali
  const words = clean.split(/\s+/).filter(Boolean);
  const uniqueRatio = words.length > 0 ? new Set(words.map((w) => w.toLowerCase())).size / words.length : 0;
  if (words.length >= 80 && uniqueRatio >= 0.62 && sentences.length >= 4) {
    score += 10;
    reasons.push("Kepadatan kosakata formal tinggi untuk jawaban ujian");
  }

  // 5. Sinyal perilaku selama pengerjaan (percobaan paste / pindah tab)
  if ((extraSignals?.pasteBlockedCount || 0) > 0) {
    score += 15;
    reasons.push(
      `Terdeteksi ${extraSignals?.pasteBlockedCount}x percobaan Paste yang diblokir`
    );
  }

  const finalScore = Math.min(99, Math.max(0, Math.round(score)));

  if (finalScore >= 65) {
    return {
      score: finalScore,
      level: "high",
      label: "Indikasi AI Tinggi",
      reasons,
    };
  }
  if (finalScore >= 35) {
    return {
      score: finalScore,
      level: "medium",
      label: "Perlu Tinjauan (Sedang)",
      reasons,
    };
  }
  return {
    score: finalScore,
    level: "low",
    label: "Indikasi AI Rendah (Wajar)",
    reasons: reasons.length > 0 ? reasons : ["Gaya penulisan tampak alami"],
  };
}
