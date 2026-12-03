import type { Question } from "@/types/database";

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

export interface AiGradeRecommendation {
  recommendedScore: number;
  maxPoints: number;
  percentage: number;
  category: "Sangat Baik" | "Baik" | "Cukup" | "Kurang" | "Kosong";
  rationale: string[];
  matchedConcepts: string[];
  missingConcepts: string[];
}

const STOP_WORDS_ID = new Set([
  "yang", "dan", "di", "ke", "dari", "pada", "untuk", "dengan", "adalah", "ini",
  "itu", "atau", "sebagai", "dalam", "tidak", "akan", "dapat", "juga", "oleh",
  "karena", "jika", "maka", "apa", "bagaimana", "jelaskan", "sebutkan", "uraikan",
  "berikan", "tuliskan", "menurut", "anda", "kita", "mereka", "tersebut", "satu",
  "dua", "tiga", "secara", "agar", "serta", "tentang", "antara", "lebih", "saat",
  "bisa", "harus", "sudah", "belum", "telah", "the", "and", "for", "with", "that",
  "yaitu", "yakni", "bahwa", "seperti", "suatu", "setiap", "selain", "hanya",
]);

function extractKeywords(text: string): string[] {
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOP_WORDS_ID.has(w));
  return Array.from(new Set(tokens));
}

/**
 * Menghasilkan Rekomendasi Penilaian AI untuk jawaban Essay (Uraian).
 * Jika dosen menginputkan Kunci Jawaban Uraian (referenceAnswer), penilaian AI
 * mengacu langsung pada kesesuaian konsep & kata kunci terhadap jawaban dosen.
 */
export function recommendEssayGrade(
  questionText: string,
  essayAnswer: string | null | undefined,
  maxPoints: number,
  aiDetection?: AiDetectionResult,
  referenceAnswer?: string | null
): AiGradeRecommendation {
  const clean = (essayAnswer || "").trim();
  const refClean = (referenceAnswer || "").trim();

  if (!clean) {
    return {
      recommendedScore: 0,
      maxPoints,
      percentage: 0,
      category: "Kosong",
      rationale: ["Mahasiswa tidak mengisi jawaban uraian."],
      matchedConcepts: [],
      missingConcepts: refClean ? extractKeywords(refClean).slice(0, 6) : [],
    };
  }

  const words = clean.split(/\s+/).filter(Boolean);
  const wordCount = words.length;
  const sentences = clean
    .split(/[.!?\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 8);

  const rationale: string[] = [];
  const ansLower = clean.toLowerCase();
  let totalPct = 0;
  let matchedConcepts: string[] = [];
  let missingConcepts: string[] = [];

  if (refClean.length > 0) {
    // MODE ACUAN KUNCI JAWABAN DOSEN (65% kecocokan konsep dosen + 20% kedalaman + 15% struktur)
    const refKeywords = extractKeywords(refClean);
    matchedConcepts = refKeywords.filter((kw) => ansLower.includes(kw));
    missingConcepts = refKeywords.filter((kw) => !ansLower.includes(kw));

    const refRatio =
      refKeywords.length > 0
        ? Math.min(1, matchedConcepts.length / Math.max(1, refKeywords.length * 0.75))
        : 0.7;
    const conceptScore = refRatio * 65;

    const refWordCount = refClean.split(/\s+/).filter(Boolean).length;
    const lengthRatio = Math.min(1, wordCount / Math.max(12, refWordCount * 0.6));
    const depthScore = lengthRatio * 20;

    const structureScore = sentences.length >= 2 ? 15 : 10;
    totalPct = Math.min(100, Math.round(conceptScore + depthScore + structureScore));

    rationale.push(
      `Kesesuaian dengan Kunci Jawaban Dosen: ${Math.round(refRatio * 100)}% (${matchedConcepts.length}/${refKeywords.length} konsep kunci terpenuhi)`
    );
    rationale.push(`Kelengkapan uraian: ${wordCount} kata (${sentences.length} kalimat)`);
  } else {
    // Fallback jika dosen belum mengisi kunci jawaban uraian
    const qKeywords = extractKeywords(questionText);
    matchedConcepts = qKeywords.filter((kw) => ansLower.includes(kw));
    missingConcepts = qKeywords.filter((kw) => !ansLower.includes(kw));

    const relevanceRatio =
      qKeywords.length > 0
        ? Math.min(1, matchedConcepts.length / Math.max(2, qKeywords.length * 0.65))
        : 0.7;
    const relevanceScore = relevanceRatio * 45;

    let depthScore = 6;
    if (wordCount >= 60) depthScore = 35;
    else if (wordCount >= 35) depthScore = 28;
    else if (wordCount >= 20) depthScore = 21;
    else if (wordCount >= 10) depthScore = 13;

    const uniqueWords = new Set(words.map((w) => w.toLowerCase())).size;
    const diversity = wordCount > 0 ? uniqueWords / wordCount : 0;
    const structureScore =
      sentences.length >= 2 && diversity >= 0.45
        ? 20
        : sentences.length >= 2 || diversity >= 0.4
        ? 15
        : 10;

    totalPct = Math.min(100, Math.round(relevanceScore + depthScore + structureScore));
    rationale.push(
      `Relevansi konsep terhadap soal: ${Math.round(relevanceRatio * 100)}% (${matchedConcepts.length}/${qKeywords.length} kata kunci utama dibahas)`
    );
    rationale.push(`Kelengkapan uraian: ${wordCount} kata, ${sentences.length} kalimat`);
  }

  if (aiDetection && aiDetection.level === "high") {
    rationale.push(
      `Catatan integritas: terindikasi AI tinggi (${aiDetection.score}%), dosen disarankan meninjau keaslian jawaban.`
    );
  }

  const recommendedScore = Math.max(
    0,
    Math.min(maxPoints, Math.round((totalPct / 100) * maxPoints))
  );

  let category: AiGradeRecommendation["category"] = "Kurang";
  if (totalPct >= 85) category = "Sangat Baik";
  else if (totalPct >= 70) category = "Baik";
  else if (totalPct >= 50) category = "Cukup";

  return {
    recommendedScore,
    maxPoints,
    percentage: totalPct,
    category,
    rationale,
    matchedConcepts: matchedConcepts.slice(0, 8),
    missingConcepts: missingConcepts.slice(0, 6),
  };
}

/**
 * Menghasilkan pembahasan otomatis (AI Explanation) untuk ditampilkan ke mahasiswa
 * setelah selesai mengerjakan soal Pilihan Ganda maupun Essay.
 */
export function generateAiExplanation(
  question: Question,
  studentAnswer: string
): {
  summary: string;
  correctAnswerDisplay: string;
  pointsAwarded: number;
  isCorrect: boolean | null;
} {
  const cleanAns = (studentAnswer || "").trim();

  if (question.type === "multiple_choice") {
    const correctOpt = (question.options || []).find(
      (o) => o.key.toUpperCase() === (question.correct_option || "").toUpperCase()
    );
    const chosenOpt = (question.options || []).find(
      (o) => o.key.toUpperCase() === cleanAns.toUpperCase()
    );
    const isCorrect =
      !!cleanAns &&
      cleanAns.toUpperCase() === (question.correct_option || "").toUpperCase();
    const correctDisplay = correctOpt
      ? `${correctOpt.key}. ${correctOpt.text}`
      : question.correct_option || "-";

    const summary = isCorrect
      ? `Jawaban Anda tepat! Pilihan "${correctDisplay}" adalah jawaban yang paling sesuai dengan pertanyaan "${question.question_text.slice(0, 90)}${question.question_text.length > 90 ? "..." : ""}".`
      : cleanAns
      ? `Jawaban Anda (${chosenOpt ? `${chosenOpt.key}. ${chosenOpt.text}` : cleanAns}) belum tepat. Jawaban yang benar adalah "${correctDisplay}" karena konsep tersebut yang paling tepat menjawab inti permasalahan pada soal.`
      : `Anda belum memilih jawaban pada soal ini. Jawaban yang benar adalah "${correctDisplay}".`;

    return {
      summary,
      correctAnswerDisplay: correctDisplay,
      pointsAwarded: isCorrect ? question.points : 0,
      isCorrect,
    };
  }

  // Soal Essay (Uraian)
  const aiDet = detectAiEssay(cleanAns);
  const gradeRec = recommendEssayGrade(
    question.question_text,
    cleanAns,
    question.points,
    aiDet,
    question.reference_answer
  );

  const refDisplay =
    question.reference_answer && question.reference_answer.trim().length > 0
      ? question.reference_answer.trim()
      : "Kunci jawaban referensi belum dicantumkan dosen (penilaian AI mengacu pada relevansi & kedalaman jawaban terhadap soal).";

  let summary = "";
  if (!cleanAns) {
    summary =
      "Anda belum mengisi jawaban uraian. Pelajari kunci jawaban referensi di atas untuk memahami poin-poin utama yang diharapkan.";
  } else if (question.reference_answer && question.reference_answer.trim().length > 0) {
    const matchedTxt =
      gradeRec.matchedConcepts.length > 0
        ? `Konsep kunci yang sudah tepat Anda bahas: ${gradeRec.matchedConcepts.join(", ")}. `
        : "";
    const missingTxt =
      gradeRec.missingConcepts.length > 0
        ? `Poin yang masih dapat dilengkapi agar lebih sempurna: ${gradeRec.missingConcepts.join(", ")}.`
        : "Seluruh poin konsep utama dari kunci jawaban dosen telah tercakup dengan baik!";
    summary = `Analisis AI (${gradeRec.category} — ${gradeRec.percentage}%): ${matchedTxt}${missingTxt}`;
  } else {
    summary = `Analisis AI (${gradeRec.category} — ${gradeRec.percentage}%): ${gradeRec.rationale.join(" ")}.`;
  }

  return {
    summary,
    correctAnswerDisplay: refDisplay,
    pointsAwarded: gradeRec.recommendedScore,
    isCorrect: gradeRec.percentage >= 70,
  };
}
