import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { detectAiEssay, recommendEssayGrade } from "@/lib/aiDetector";
import { extractTextFromBuffer } from "@/lib/textExtractor";

export const runtime = "nodejs";
export const maxDuration = 60;

interface GradeItemInput {
  answerId?: string;
  questionId: string;
  questionText: string;
  referenceAnswer?: string | null;
  studentAnswer: string;
  maxPoints: number;
}

interface ReportContext {
  fileName: string;
  groupName?: string;
  extractedText: string;
  inlineFile?: { mimeType: string; base64: string };
}

function guessMimeType(fileName: string, headerType: string | null): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".docx")) {
    return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  }
  if (lower.endsWith(".txt") || lower.endsWith(".md")) return "text/plain";
  return (headerType || "application/octet-stream").split(";")[0].trim();
}

function extractDriveFileId(
  driveFileId?: string | null,
  fileUrl?: string | null
): string | null {
  if (driveFileId && driveFileId.trim()) return driveFileId.trim();
  if (!fileUrl) return null;
  const m1 = fileUrl.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (m1) return m1[1];
  const m2 = fileUrl.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (m2) return m2[1];
  return null;
}

async function fetchDriveFileContext(
  submissionId: string,
  fileName: string,
  driveFileId: string | null,
  existingText: string,
  groupName?: string
): Promise<ReportContext> {
  // Jika teks ekstrak sudah cukup panjang, langsung pakai (sangat cepat!)
  if (existingText.trim().length >= 120 || !driveFileId) {
    return {
      fileName,
      groupName,
      extractedText:
        existingText.trim() ||
        `(File laporan ${fileName} tersimpan di Google Drive.)`,
    };
  }

  // Unduh langsung file dari Google Drive untuk dibaca Gemini (mendukung PDF/Gambar/DOCX/TXT)
  try {
    const dlUrl = `https://drive.google.com/uc?export=download&id=${encodeURIComponent(
      driveFileId
    )}`;
    const dlRes = await fetch(dlUrl, {
      redirect: "follow",
      signal: AbortSignal.timeout(5000),
    });

    if (dlRes.ok) {
      const contentType = dlRes.headers.get("content-type") || "";
      // Pastikan bukan halaman HTML konfirmasi/login Drive
      if (!contentType.includes("text/html")) {
        const arrBuf = await dlRes.arrayBuffer();
        const buf = Buffer.from(arrBuf);
        const mimeType = guessMimeType(fileName, contentType);

        // Jika PDF atau Gambar <= 4 MB, kirim langsung sebagai inlineData ke Gemini Multimodal!
        if (
          buf.length > 0 &&
          buf.length <= 4 * 1024 * 1024 &&
          (mimeType === "application/pdf" || mimeType.startsWith("image/"))
        ) {
          const textAttempt = extractTextFromBuffer(buf, fileName, mimeType);
          if (textAttempt.length >= 120) {
            const admin = createAdminClient();
            await admin
              .from("assignment_submissions")
              .update({ extracted_text: textAttempt })
              .eq("id", submissionId);
            return { fileName, groupName, extractedText: textAttempt };
          }
          return {
            fileName,
            groupName,
            extractedText: existingText || `(Dokumen ${fileName} dilampirkan langsung dari Google Drive.)`,
            inlineFile: { mimeType, base64: buf.toString("base64") },
          };
        }

        // Untuk DOCX / TXT / lainnya, ekstrak teks & simpan cache ke Supabase
        const extracted = extractTextFromBuffer(buf, fileName, mimeType);
        if (extracted.length > 0) {
          const admin = createAdminClient();
          await admin
            .from("assignment_submissions")
            .update({ extracted_text: extracted })
            .eq("id", submissionId);
          return { fileName, groupName, extractedText: extracted };
        }
      }
    }
  } catch {
    // Abaikan timeout unduh Drive; tetap gunakan metadata/notes yang ada
  }

  return {
    fileName,
    groupName,
    extractedText:
      existingText.trim() ||
      `(File laporan ${fileName} tersimpan di Google Drive.)`,
  };
}

async function findSubmissionForAssessment(
  targetAssessmentId: string,
  studentId: string
): Promise<ReportContext | null> {
  const admin = createAdminClient();

  // 1. Cek apakah mahasiswa tergabung dalam kelompok pada assessment penugasan (sebagai ketua atau anggota)
  const [{ data: ledGroup }, { data: memberRows }] = await Promise.all([
    admin
      .from("assessment_groups")
      .select("id, name, leader_id")
      .eq("assessment_id", targetAssessmentId)
      .eq("leader_id", studentId)
      .maybeSingle(),
    admin
      .from("assessment_group_members")
      .select("group:assessment_groups!inner(id, name, leader_id, assessment_id)")
      .eq("student_id", studentId)
      .eq("group.assessment_id", targetAssessmentId)
      .limit(1),
  ]);

  const memberGroupRaw = memberRows?.[0]?.group as unknown;
  const memberGroup = (
    Array.isArray(memberGroupRaw) ? memberGroupRaw[0] : memberGroupRaw
  ) as { id: string; name: string; leader_id: string } | null | undefined;

  const group = ledGroup || memberGroup || null;

  if (group) {
    const { data: grpSub } = await admin
      .from("assignment_submissions")
      .select("id, file_name, file_url, drive_file_id, extracted_text, notes")
      .eq("assessment_id", targetAssessmentId)
      .or(`group_id.eq.${group.id},student_id.eq.${group.leader_id}`)
      .maybeSingle();

    if (grpSub) {
      return fetchDriveFileContext(
        grpSub.id,
        grpSub.file_name,
        extractDriveFileId(grpSub.drive_file_id, grpSub.file_url),
        grpSub.extracted_text || grpSub.notes || "",
        group.name
      );
    }
  }

  // 2. Fallback: cek pengumpulan individu mahasiswa pada assessment penugasan
  const { data: indivSub } = await admin
    .from("assignment_submissions")
    .select("id, file_name, file_url, drive_file_id, extracted_text, notes")
    .eq("assessment_id", targetAssessmentId)
    .eq("student_id", studentId)
    .maybeSingle();

  if (indivSub) {
    return fetchDriveFileContext(
      indivSub.id,
      indivSub.file_name,
      extractDriveFileId(indivSub.drive_file_id, indivSub.file_url),
      indivSub.extracted_text || indivSub.notes || ""
    );
  }

  return null;
}

async function findStudentReportContext(
  assessment: { id: string; course_id: string; reference_assessment_id?: string | null },
  studentId: string
): Promise<ReportContext | null> {
  // 1. Jika Quiz sudah ditautkan ke assessment penugasan tertentu, gunakan itu
  if (assessment.reference_assessment_id) {
    return findSubmissionForAssessment(assessment.reference_assessment_id, studentId);
  }

  // 2. Otomatis cari assessment penugasan (Google Drive) terbaru di matakuliah yang sama yang sudah dikumpulkan mahasiswa/kelompoknya
  const admin = createAdminClient();
  const { data: courseAssignments } = await admin
    .from("assessments")
    .select("id")
    .eq("course_id", assessment.course_id)
    .eq("type", "assignment")
    .order("created_at", { ascending: false })
    .limit(5);

  for (const a of courseAssignments || []) {
    const found = await findSubmissionForAssessment(a.id, studentId);
    if (found) return found;
  }

  return null;
}

async function gradeSingleWithGemini(
  item: GradeItemInput,
  reportCtx: ReportContext | null
): Promise<{
  score: number;
  feedback: string;
  provider: "gemini" | "local";
}> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();

  if (!item.studentAnswer || item.studentAnswer.trim().length === 0) {
    return {
      score: 0,
      feedback: "Mahasiswa tidak mengisi jawaban uraian.",
      provider: apiKey ? "gemini" : "local",
    };
  }

  if (apiKey) {
    try {
      const promptParts = [
        "Anda adalah asisten dosen penilai ujian essay universitas yang objektif, ketat, dan jelas dalam Bahasa Indonesia.",
        `Skor maksimal soal ini: ${item.maxPoints} poin (bilangan bulat 0 sampai ${item.maxPoints}).`,
        `\nSOAL:\n${item.questionText}`,
      ];

      if (item.referenceAnswer && item.referenceAnswer.trim()) {
        promptParts.push(`\nKUNCI JAWABAN REFERENSI DOSEN:\n${item.referenceAnswer.trim()}`);
      }

      if (reportCtx) {
        promptParts.push(
          `\nDOKUMEN PENUGASAN / LAPORAN GOOGLE DRIVE MAHASISWA${
            reportCtx.groupName ? ` (${reportCtx.groupName})` : ""
          } — File: ${reportCtx.fileName}:\n${reportCtx.extractedText.slice(0, 10000)}`
        );
        promptParts.push(
          "\nINSTRUKSI KHUSUS ACUAN GOOGLE DRIVE: Koreksi jawaban essay mahasiswa DENGAN MENGACU langsung pada dokumen penugasan/laporan Google Drive di atas (termasuk lampiran dokumen PDF/gambar jika ada). Pastikan jawaban essay konsisten, akurat, dan sesuai dengan isi laporan yang mereka kumpulkan. Jika bertentangan atau tidak sesuai laporan mereka, kurangi nilai secara proporsional dan sebutkan alasannya dengan jelas agar dosen tidak perlu memeriksa ulang manual."
        );
      }

      promptParts.push(`\nJAWABAN MAHASISWA:\n${item.studentAnswer.trim()}`);
      promptParts.push(
        `\nKembalikan HANYA JSON valid dengan format persis berikut:
{
  "score": <angka bulat 0 sampai ${item.maxPoints}>,
  "feedback": "<penjelasan penilaian singkat 2-4 kalimat dalam Bahasa Indonesia, mencakup kesesuaian dengan kunci jawaban${
    reportCtx ? " dan dokumen penugasan Google Drive" : ""
  } serta pembahasan yang benar>"
}`
      );

      const userParts: Array<
        { text: string } | { inlineData: { mimeType: string; data: string } }
      > = [];
      if (reportCtx?.inlineFile) {
        userParts.push({
          inlineData: {
            mimeType: reportCtx.inlineFile.mimeType,
            data: reportCtx.inlineFile.base64,
          },
        });
      }
      userParts.push({ text: promptParts.join("\n") });

      const modelsToTry = ["gemini-flash-lite-latest", "gemini-flash-latest"];
      let res: Response | null = null;
      for (const modelName of modelsToTry) {
        try {
          const attemptRes = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(
              apiKey
            )}`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              signal: AbortSignal.timeout(6500),
              body: JSON.stringify({
                contents: [{ role: "user", parts: userParts }],
                generationConfig: {
                  temperature: 0.2,
                  maxOutputTokens: 350,
                  responseMimeType: "application/json",
                },
              }),
            }
          );
          if (attemptRes.ok) {
            res = attemptRes;
            break;
          }
        } catch {
          // Timeout / error jaringan -> coba model fallback berikutnya
        }
      }

      if (res && res.ok) {
        const json = (await res.json()) as {
          candidates?: { content?: { parts?: { text?: string }[] } }[];
        };
        const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text || "";
        const parsed = JSON.parse(rawText) as { score?: number; feedback?: string };
        const clampedScore = Math.max(
          0,
          Math.min(item.maxPoints, Math.round(Number(parsed.score) || 0))
        );
        const feedback =
          (parsed.feedback || "").trim() ||
          `Dinilai oleh Gemini AI (${clampedScore}/${item.maxPoints} poin).`;

        return {
          score: clampedScore,
          feedback: reportCtx
            ? `[Gemini AI · Acuan Drive: ${reportCtx.fileName}${
                reportCtx.groupName ? ` - ${reportCtx.groupName}` : ""
              }] ${feedback}`
            : `[Gemini AI] ${feedback}`,
          provider: "gemini",
        };
      }
    } catch {
      // Fallback ke scorer lokal di bawah
    }
  }

  // Fallback lokal (tetap menggabungkan referensi laporan jika ada)
  const combinedRef = [item.referenceAnswer || "", reportCtx?.extractedText || ""]
    .filter(Boolean)
    .join("\n");
  const aiDet = detectAiEssay(item.studentAnswer);
  const localRec = recommendEssayGrade(
    item.questionText,
    item.studentAnswer,
    item.maxPoints,
    aiDet,
    combinedRef || null
  );

  return {
    score: localRec.recommendedScore,
    feedback: `${
      reportCtx ? `[Acuan Drive: ${reportCtx.fileName}] ` : ""
    }${localRec.rationale.join(" ")}${
      !apiKey
        ? " (Tip: tambahkan GEMINI_API_KEY di Vercel Environment Variables untuk penilaian mendalam Gemini)."
        : ""
    }`,
    provider: "local",
  };
}

export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Sesi login tidak valid." }, { status: 401 });
    }

    const body = (await req.json()) as {
      assessmentId: string;
      studentId?: string;
      attemptId?: string;
      items?: GradeItemInput[];
      persistToDb?: boolean;
    };

    const assessmentId = body.assessmentId;
    const studentId = body.studentId || user.id;
    const items = body.items || [];

    if (!assessmentId || items.length === 0) {
      return NextResponse.json(
        { error: "assessmentId dan items wajib diisi." },
        { status: 400 }
      );
    }

    const admin = createAdminClient();
    const { data: assessment } = await admin
      .from("assessments")
      .select("id, course_id, reference_assessment_id")
      .eq("id", assessmentId)
      .single();

    let reportCtx: ReportContext | null = null;
    if (assessment) {
      reportCtx = await findStudentReportContext(assessment, studentId);
    }

    const results = await Promise.all(
      items.map(async (item) => {
        const graded = await gradeSingleWithGemini(item, reportCtx);
        return {
          questionId: item.questionId,
          answerId: item.answerId,
          score: graded.score,
          feedback: graded.feedback,
          provider: graded.provider,
        };
      })
    );

    // Opsional: simpan langsung hasil penilaian ke quiz_answers & hitung ulang quiz_attempts
    if (body.persistToDb && body.attemptId) {
      for (const r of results) {
        if (r.answerId) {
          await admin
            .from("quiz_answers")
            .update({
              points_awarded: r.score,
              ai_feedback: r.feedback,
            })
            .eq("id", r.answerId);
        }
      }

      const [{ data: attemptRow }, { data: allAns }] = await Promise.all([
        admin
          .from("quiz_attempts")
          .select("auto_score, penalty_points, penalty_approved")
          .eq("id", body.attemptId)
          .single(),
        admin
          .from("quiz_answers")
          .select("points_awarded, question:questions(type)")
          .eq("attempt_id", body.attemptId),
      ]);

      if (attemptRow && allAns) {
        const manualScore = allAns.reduce((sum, a) => {
          const qObj = Array.isArray(a.question) ? a.question[0] : a.question;
          if (qObj && qObj.type !== "multiple_choice") {
            return sum + (Number(a.points_awarded) || 0);
          }
          return sum;
        }, 0);
        const appliedPenalty = attemptRow.penalty_approved
          ? Number(attemptRow.penalty_points) || 0
          : 0;
        const totalScore = Math.max(
          0,
          (Number(attemptRow.auto_score) || 0) + manualScore - appliedPenalty
        );

        await admin
          .from("quiz_attempts")
          .update({
            manual_score: manualScore,
            total_score: totalScore,
          })
          .eq("id", body.attemptId);
      }
    }

    return NextResponse.json({
      ok: true,
      reportContext: reportCtx
        ? { fileName: reportCtx.fileName, groupName: reportCtx.groupName || null }
        : null,
      results,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Gagal melakukan koreksi Gemini AI.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
