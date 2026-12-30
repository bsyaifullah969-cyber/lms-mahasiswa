import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

/**
 * Validasi & siapkan parameter upload langsung dari browser ke Google Apps Script
 * untuk file berukuran besar (> 3.5 MB hingga 15 MB) agar tidak terkena limit 4.5 MB Vercel Serverless.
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

    const scriptUrl = process.env.GOOGLE_DRIVE_APPS_SCRIPT_URL?.trim();
    if (!scriptUrl) {
      return NextResponse.json(
        {
          error:
            "Upload file > 3.5 MB membutuhkan GOOGLE_DRIVE_APPS_SCRIPT_URL terkonfigurasi di server.",
        },
        { status: 503 }
      );
    }

    const body = (await req.json()) as {
      assessmentId?: string;
      courseId?: string;
      groupId?: string | null;
      fileName?: string;
      fileSize?: number;
    };

    const assessmentId = String(body.assessmentId || "").trim();
    const courseId = String(body.courseId || "").trim();
    const groupId = body.groupId ? String(body.groupId).trim() : null;
    const fileName = String(body.fileName || "tugas").trim();
    const fileSize = Number(body.fileSize || 0);

    if (!assessmentId || !courseId) {
      return NextResponse.json(
        { error: "assessmentId dan courseId wajib diisi." },
        { status: 400 }
      );
    }

    const admin = createAdminClient();
    const [{ data: assessment }, { data: course }, { data: profile }] = await Promise.all([
      admin.from("assessments").select("*").eq("id", assessmentId).single(),
      admin.from("courses").select("id, code, name").eq("id", courseId).single(),
      admin.from("profiles").select("id, full_name, nim").eq("id", user.id).single(),
    ]);

    if (!assessment || assessment.type !== "assignment") {
      return NextResponse.json({ error: "Asesmen penugasan tidak ditemukan." }, { status: 404 });
    }
    if (!course) {
      return NextResponse.json({ error: "Matakuliah tidak ditemukan." }, { status: 404 });
    }

    const maxFileMb = Math.min(15, Math.max(0.5, Number(assessment.max_file_size_mb) || 15));
    if (fileSize > maxFileMb * 1024 * 1024) {
      const actualMb = (fileSize / (1024 * 1024)).toFixed(2);
      return NextResponse.json(
        {
          error: `Ukuran file terlalu besar (${actualMb} MB). Batas maksimal penugasan ini adalah ${maxFileMb} MB.`,
        },
        { status: 413 }
      );
    }

    let resolvedGroupId: string | null = null;
    let groupLabel = "";
    if (assessment.submission_mode === "group") {
      const [{ data: ledGrp }, { data: memRows }] = await Promise.all([
        admin
          .from("assessment_groups")
          .select("id, name, leader_id")
          .eq("assessment_id", assessmentId)
          .eq("leader_id", user.id)
          .maybeSingle(),
        admin
          .from("assessment_group_members")
          .select("group:assessment_groups!inner(id, name, leader_id, assessment_id)")
          .eq("student_id", user.id)
          .eq("group.assessment_id", assessmentId)
          .limit(1),
      ]);

      const memGrpRaw = memRows?.[0]?.group as unknown;
      const memGrp = (Array.isArray(memGrpRaw) ? memGrpRaw[0] : memGrpRaw) as
        | { id: string; name: string; leader_id: string }
        | null
        | undefined;
      const grp = ledGrp || memGrp || null;

      if (!grp || (groupId && grp.id !== groupId)) {
        return NextResponse.json(
          {
            error:
              "Penugasan ini bertipe Kelompok. Anda belum terdaftar sebagai anggota kelompok mana pun.",
          },
          { status: 403 }
        );
      }

      const { data: existingGrpSub } = await admin
        .from("assignment_submissions")
        .select("id, student_id, student:profiles!assignment_submissions_student_id_fkey(full_name)")
        .eq("assessment_id", assessmentId)
        .eq("group_id", grp.id)
        .maybeSingle();

      if (existingGrpSub && existingGrpSub.student_id !== user.id) {
        const uploaderRaw = existingGrpSub.student as unknown;
        const uploader = (Array.isArray(uploaderRaw) ? uploaderRaw[0] : uploaderRaw) as {
          full_name?: string;
        } | null;
        return NextResponse.json(
          {
            error: `Tugas kelompok "${grp.name}" sudah dikumpulkan oleh ${
              uploader?.full_name || "anggota kelompok lain"
            }. Anggota lain tidak perlu mengupload lagi.`,
          },
          { status: 409 }
        );
      }

      resolvedGroupId = grp.id;
      groupLabel = grp.name;
    }

    const folderName = `${course.code} - ${course.name}`;
    const prefixName = resolvedGroupId
      ? `[${groupLabel}]`
      : `[${profile?.nim || profile?.full_name || "Mhs"}]`;
    const driveFileName = `${prefixName}_${assessment.title.slice(0, 40)}_${fileName}`;

    return NextResponse.json({
      ok: true,
      uploadUrl: scriptUrl,
      rootFolderId: process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID || "",
      secret: process.env.GOOGLE_DRIVE_APPS_SCRIPT_SECRET || "",
      folderName,
      driveFileName,
      resolvedGroupId,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Gagal menyiapkan upload Google Drive.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
