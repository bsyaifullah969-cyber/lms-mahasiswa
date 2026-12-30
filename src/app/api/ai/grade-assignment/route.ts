import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { extractTextFromBuffer } from "@/lib/textExtractor";

export const runtime = "nodejs";
export const maxDuration = 60;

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

export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Sesi login tidak valid." }, { status: 401 });
    }

    const admin = createAdminClient();
    const { data: profile } = await admin
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single();

    if (!profile || (profile.role !== "dosen" && profile.role !== "super_admin")) {
      return NextResponse.json(
        { error: "Hanya Dosen / Super Admin yang dapat menilai penugasan dengan Gemini AI." },
        { status: 403 }
      );
    }

    const body = (await req.json()) as { submissionId?: string };
    const submissionId = String(body.submissionId || "").trim();
    if (!submissionId) {
      return NextResponse.json({ error: "submissionId wajib diisi." }, { status: 400 });
    }

    const { data: sub } = await admin
      .from("assignment_submissions")
      .select("*, assessment:assessments(id, title, description, submission_mode, grading_rubric)")
      .eq("id", submissionId)
      .single();

    if (!sub) {
      return NextResponse.json({ error: "Data pengumpulan tugas tidak ditemukan." }, { status: 404 });
    }

    const asmtRaw = sub.assessment as unknown;
    const asmt = (Array.isArray(asmtRaw) ? asmtRaw[0] : asmtRaw) as {
      id: string;
      title: string;
      description: string | null;
      submission_mode?: string;
      grading_rubric?: string | null;
    } | null;

    let docText = String(sub.extracted_text || "").trim();
    let inlineFile: { mimeType: string; data: string } | null = null;
    const driveId = extractDriveFileId(sub.drive_file_id, sub.file_url);

    // Jika teks ekstrak belum memadai, unduh langsung dari Google Drive untuk dibaca Gemini
    if (docText.length < 120 && driveId) {
      try {
        const dlUrl = `https://drive.google.com/uc?export=download&id=${encodeURIComponent(
          driveId
        )}`;
        const dlRes = await fetch(dlUrl, {
          redirect: "follow",
          signal: AbortSignal.timeout(5500),
        });
        if (dlRes.ok) {
          const ct = dlRes.headers.get("content-type") || "";
          if (!ct.includes("text/html")) {
            const buf = Buffer.from(await dlRes.arrayBuffer());
            const mimeType = guessMimeType(sub.file_name, ct);

            if (
              buf.length > 0 &&
              buf.length <= 4 * 1024 * 1024 &&
              (mimeType === "application/pdf" || mimeType.startsWith("image/"))
            ) {
              const extracted = extractTextFromBuffer(buf, sub.file_name, mimeType);
              if (extracted.length >= 120) {
                docText = extracted;
                await admin
                  .from("assignment_submissions")
                  .update({ extracted_text: extracted })
                  .eq("id", sub.id);
              } else {
                inlineFile = { mimeType, data: buf.toString("base64") };
              }
            } else {
              const extracted = extractTextFromBuffer(buf, sub.file_name, mimeType);
              if (extracted.length > 0) {
                docText = extracted;
                await admin
                  .from("assignment_submissions")
                  .update({ extracted_text: extracted })
                  .eq("id", sub.id);
              }
            }
          }
        }
      } catch {
        // lanjut dengan data yang ada
      }
    }

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      return NextResponse.json(
        { error: "GEMINI_API_KEY belum dikonfigurasi pada server." },
        { status: 503 }
      );
    }

    const promptText = [
      "Anda adalah asisten dosen universitas yang menilai file tugas mahasiswa secara objektif, teliti, dan konstruktif dalam Bahasa Indonesia.",
      `JUDUL PENUGASAN: ${asmt?.title || "Penugasan"}`,
      asmt?.description ? `INSTRUKSI DOSEN:\n${asmt.description}` : "",
      asmt?.grading_rubric
        ? `RUBRIK PENILAIAN DOSEN (ACUAN UTAMA PEMBERIAN SKOR):\n${asmt.grading_rubric}`
        : "",
      `NAMA FILE MAHASISWA: ${sub.file_name}`,
      sub.notes ? `CATATAN MAHASISWA: ${sub.notes}` : "",
      docText
        ? `\nISI DOKUMEN TUGAS MAHASISWA:\n${docText.slice(0, 12000)}`
        : inlineFile
        ? "\n(Isi dokumen tugas terlampir langsung sebagai file PDF/gambar.)"
        : "\n(Isi dokumen tidak dapat diekstrak; berikan evaluasi berdasarkan nama file & catatan mahasiswa.)",
      `\nBerikan nilai skala 0 sampai 100 (bilangan bulat) dan feedback singkat 2-4 kalimat yang jelas dalam Bahasa Indonesia (sebutkan kelebihan, kekurangan, dan kesesuaian dengan instruksi dosen).`,
      `Kembalikan HANYA JSON valid dengan format persis berikut:
{
  "grade": <angka bulat 0 sampai 100>,
  "feedback": "<feedback penilaian dalam Bahasa Indonesia>"
}`,
    ]
      .filter(Boolean)
      .join("\n");

    const userParts: Array<
      { text: string } | { inlineData: { mimeType: string; data: string } }
    > = [];
    if (inlineFile) {
      userParts.push({ inlineData: inlineFile });
    }
    userParts.push({ text: promptText });

    const modelsToTry = ["gemini-flash-lite-latest", "gemini-flash-latest"];
    let res: Response | null = null;
    let lastErrDetail = "";

    for (const modelName of modelsToTry) {
      try {
        const attemptRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(
            apiKey
          )}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: AbortSignal.timeout(inlineFile ? 25000 : 15000),
            body: JSON.stringify({
              contents: [{ role: "user", parts: userParts }],
              generationConfig: {
                temperature: 0.2,
                maxOutputTokens: 500,
                responseMimeType: "application/json",
              },
            }),
          }
        );
        if (attemptRes.ok) {
          res = attemptRes;
          break;
        }
        const errBody = await attemptRes.text().catch(() => "");
        lastErrDetail = `${modelName} HTTP ${attemptRes.status}: ${errBody.slice(0, 160)}`;
      } catch (e) {
        lastErrDetail = `${modelName}: ${e instanceof Error ? e.message : "timeout"}`;
      }
    }

    if (!res || !res.ok) {
      const isQuota = lastErrDetail.includes("429") || lastErrDetail.toLowerCase().includes("quota");
      return NextResponse.json(
        {
          error: isQuota
            ? "Kuota request Gemini AI sementara penuh (HTTP 429). Tunggu 30–60 detik lalu klik ulang."
            : `Gemini AI gagal merespons (${lastErrDetail || "timeout"}). Silakan coba klik ulang beberapa saat lagi.`,
        },
        { status: isQuota ? 429 : 504 }
      );
    }

    const json = (await res.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text || "";
    const parsed = JSON.parse(rawText) as { grade?: number; feedback?: string };
    const grade = Math.max(0, Math.min(100, Math.round(Number(parsed.grade) || 0)));
    const feedback = `[Gemini AI] ${
      (parsed.feedback || "").trim() || `Penugasan dinilai ${grade}/100.`
    }`;

    const { error: updErr } = await admin
      .from("assignment_submissions")
      .update({ grade, feedback })
      .eq("id", sub.id);

    if (updErr) {
      return NextResponse.json(
        { error: "Gagal menyimpan nilai Gemini: " + updErr.message },
        { status: 500 }
      );
    }

    return NextResponse.json({ ok: true, grade, feedback });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Gagal menilai penugasan dengan Gemini AI.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
