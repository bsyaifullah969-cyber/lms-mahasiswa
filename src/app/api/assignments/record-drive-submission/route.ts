import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

/**
 * Mencatat metadata file yang sudah berhasil diupload langsung dari browser ke Google Drive
 * (tidak menyimpan file biner di Supabase).
 */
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
      assessmentId?: string;
      groupId?: string | null;
      fileUrl?: string;
      fileName?: string;
      driveFileId?: string;
      notes?: string;
    };

    const assessmentId = String(body.assessmentId || "").trim();
    const fileUrl = String(body.fileUrl || "").trim();
    const fileName = String(body.fileName || "").trim();
    const driveFileId = String(body.driveFileId || "").trim();
    const notes = String(body.notes || "").trim();
    const groupId = body.groupId ? String(body.groupId).trim() : null;

    if (!assessmentId || !fileUrl || !fileName) {
      return NextResponse.json(
        { error: "assessmentId, fileUrl, dan fileName wajib diisi." },
        { status: 400 }
      );
    }

    const admin = createAdminClient();
    const { data: saved, error: dbErr } = await admin
      .from("assignment_submissions")
      .upsert(
        {
          assessment_id: assessmentId,
          student_id: user.id,
          group_id: groupId,
          file_url: fileUrl,
          file_name: fileName,
          drive_file_id: driveFileId || null,
          extracted_text: null,
          notes: notes || null,
          submitted_at: new Date().toISOString(),
        },
        { onConflict: "assessment_id,student_id" }
      )
      .select()
      .single();

    if (dbErr) {
      return NextResponse.json(
        { error: `File terupload ke Google Drive, tetapi gagal mencatat metadata: ${dbErr.message}` },
        { status: 500 }
      );
    }

    return NextResponse.json({ ok: true, submission: saved });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Gagal menyimpan metadata pengumpulan.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
