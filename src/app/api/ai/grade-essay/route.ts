import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { detectAiEssay, recommendEssayGrade } from "@/lib/aiDetector";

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
}

async function findStudentReportContext(
  referenceAssessmentId: string,
  studentId: string
): Promise<ReportContext | null> {
  const admin = createAdminClient();

  // 1. Cek apakah mahasiswa tergabung dalam kelompok pada assessment referensi (sebagai ketua atau anggota)
  const [{ data: ledGroup }, { data: memberRows }] = await Promise.all([
    admin
      .from("assessment_groups")
      .select("id, name, leader_id")
      .eq("assessment_id", referenceAssessmentId)
      .eq("leader_id", studentId)
      .maybeSingle(),
    admin
      .from("assessment_group_members")
      .select("group:assessment_groups!inner(id, name, leader_id, assessment_id)")
      .eq("student_id", studentId)
      .eq("group.assessment_id", referenceAssessmentId)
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
      .select("file_name, extracted_text, notes")
      .eq("assessment_id", referenceAssessmentId)
      .or(`group_id.eq.${group.id},student_id.eq.${group.leader_id}`)
      .maybeSingle();

    if (grpSub) {
      return {
        fileName: grpSub.file_name,
        groupName: group.name,
        extractedText:
          grpSub.extracted_text ||
          grpSub.notes ||
          `(File laporan ${grpSub.file_name} terupload namun teks dokumen tidak dapat diekstrak.)`,
      };
    }
  }

  // 2. Fallback: cek pengumpulan individu mahasiswa pada assessment referensi
  const { data: indivSub } = await admin
    .from("assignment_submissions")
    .select("file_name, extracted_text, notes")
    .eq("assessment_id", referenceAssessmentId)
    .eq("student_id", studentId)
    .maybeSingle();

  if (indivSub) {
    return {
      fileName: indivSub.file_name,
      extractedText:
        indivSub.extracted_text ||
        indivSub.notes ||
        `(File laporan ${indivSub.file_name} terupload namun teks dokumen tidak dapat diekstrak.)`,
    };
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
          `\nLAPORAN PROYEK AKHIR / PENUGASAN KELOMPOK YANG DIKUMPULKAN MAHASISWA${
            reportCtx.groupName ? ` (${reportCtx.groupName})` : ""
          } — File: ${reportCtx.fileName}:\n${reportCtx.extractedText.slice(0, 14000)}`
        );
        promptParts.push(
          "\nINSTRUKSI KHUSUS ACUAN LAPORAN: Koreksi jawaban essay mahasiswa DENGAN MENGACU pada laporan proyek/tugas kelompok di atas. Pastikan jawaban mahasiswa benar-benar sesuai, konsisten, dan mencerminkan isi proyek yang mereka kumpulkan. Jika jawaban mahasiswa tidak sesuai atau bertentangan dengan laporan kelompoknya, kurangi nilai secara proporsional dan jelaskan ketidaksesuaiannya."
        );
      }

      promptParts.push(`\nJAWABAN MAHASISWA:\n${item.studentAnswer.trim()}`);
      promptParts.push(
        `\nKembalikan HANYA JSON valid dengan format persis berikut:
{
  "score": <angka bulat 0 sampai ${item.maxPoints}>,
  "feedback": "<penjelasan penilaian singkat 2-4 kalimat dalam Bahasa Indonesia, mencakup kesesuaian dengan kunci jawaban${
    reportCtx ? " dan laporan proyek kelompok" : ""
  } serta pembahasan yang benar>"
}`
      );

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
              signal: AbortSignal.timeout(5500),
              body: JSON.stringify({
                contents: [{ role: "user", parts: [{ text: promptParts.join("\n") }] }],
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
          // Timeout / error jaringan pada model ini -> lanjut ke model fallback berikutnya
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
            ? `[Gemini AI · Acuan Laporan: ${reportCtx.fileName}${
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
      reportCtx ? `[Acuan Laporan: ${reportCtx.fileName}] ` : ""
    }${localRec.rationale.join(" ")}${
      !apiKey
        ? " (Tip: tambahkan GEMINI_API_KEY di Vercel Environment Variables untuk penilaian mendalam Gemini 2.5 Flash)."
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
      .select("id, reference_assessment_id")
      .eq("id", assessmentId)
      .single();

    let reportCtx: ReportContext | null = null;
    if (assessment?.reference_assessment_id) {
      reportCtx = await findStudentReportContext(
        assessment.reference_assessment_id,
        studentId
      );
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
