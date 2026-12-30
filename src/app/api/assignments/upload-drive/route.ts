import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { extractTextFromBuffer } from "@/lib/textExtractor";

export const runtime = "nodejs";
export const maxDuration = 60;

interface DriveUploadResult {
  fileId: string;
  webViewLink: string;
}

async function getOAuthAccessToken(): Promise<string> {
  const clientId = process.env.GOOGLE_DRIVE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_DRIVE_CLIENT_SECRET;
  const refreshToken = process.env.GOOGLE_DRIVE_REFRESH_TOKEN;

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId || "",
      client_secret: clientSecret || "",
      refresh_token: refreshToken || "",
      grant_type: "refresh_token",
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gagal refresh token Google Drive OAuth: ${errText}`);
  }
  const data = (await res.json()) as { access_token?: string };
  if (!data.access_token) throw new Error("Access token Google Drive kosong.");
  return data.access_token;
}

async function getServiceAccountAccessToken(): Promise<string> {
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || "";
  const privateKey = (process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY || "").replace(
    /\\n/g,
    "\n"
  );
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
  const claim = Buffer.from(
    JSON.stringify({
      iss: email,
      scope: "https://www.googleapis.com/auth/drive",
      aud: "https://oauth2.googleapis.com/token",
      exp: now + 3600,
      iat: now,
    })
  ).toString("base64url");

  const signature = crypto
    .createSign("RSA-SHA256")
    .update(`${header}.${claim}`)
    .sign(privateKey, "base64url");

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${header}.${claim}.${signature}`,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gagal autentikasi Google Service Account: ${errText}`);
  }
  const data = (await res.json()) as { access_token?: string };
  if (!data.access_token) throw new Error("Access token Service Account kosong.");
  return data.access_token;
}

async function findOrCreateDriveFolder(
  accessToken: string,
  folderName: string,
  parentId?: string
): Promise<string> {
  const escaped = folderName.replace(/'/g, "\\'");
  const parentFilter = parentId ? ` and '${parentId}' in parents` : "";
  const q = `mimeType='application/vnd.google-apps.folder' and name='${escaped}' and trashed=false${parentFilter}`;

  const searchRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
      q
    )}&fields=files(id,name)&supportsAllDrives=true&includeItemsFromAllDrives=true`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );

  if (searchRes.ok) {
    const searchData = (await searchRes.json()) as { files?: { id: string }[] };
    if (searchData.files && searchData.files.length > 0) {
      return searchData.files[0].id;
    }
  }

  const createRes = await fetch(
    "https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: folderName,
        mimeType: "application/vnd.google-apps.folder",
        ...(parentId ? { parents: [parentId] } : {}),
      }),
    }
  );

  if (!createRes.ok) {
    const errText = await createRes.text();
    throw new Error(`Gagal membuat folder matakuliah di Google Drive: ${errText}`);
  }

  const created = (await createRes.json()) as { id: string };
  return created.id;
}

async function uploadViaDriveApi(
  accessToken: string,
  courseFolderName: string,
  fileName: string,
  mimeType: string,
  fileBuffer: Buffer
): Promise<DriveUploadResult> {
  const rootFolderId = process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID?.trim() || undefined;
  const folderId = await findOrCreateDriveFolder(accessToken, courseFolderName, rootFolderId);

  const boundary = `lms_drive_boundary_${Date.now()}`;
  const metadata = JSON.stringify({
    name: fileName,
    parents: [folderId],
  });

  const prefix = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: ${
      mimeType || "application/octet-stream"
    }\r\n\r\n`,
    "utf-8"
  );
  const suffix = Buffer.from(`\r\n--${boundary}--`, "utf-8");
  const body = Buffer.concat([prefix, fileBuffer, suffix]);

  const uploadRes = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,webViewLink",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );

  if (!uploadRes.ok) {
    const errText = await uploadRes.text();
    throw new Error(`Gagal mengupload file ke Google Drive: ${errText}`);
  }

  const uploaded = (await uploadRes.json()) as { id: string; webViewLink?: string };

  // Beri izin baca link agar dosen & anggota kelompok bisa membuka file langsung
  await fetch(
    `https://www.googleapis.com/drive/v3/files/${uploaded.id}/permissions?supportsAllDrives=true`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ role: "reader", type: "anyone" }),
    }
  ).catch(() => {});

  return {
    fileId: uploaded.id,
    webViewLink:
      uploaded.webViewLink || `https://drive.google.com/file/d/${uploaded.id}/view`,
  };
}

async function uploadViaAppsScript(
  scriptUrl: string,
  courseFolderName: string,
  fileName: string,
  mimeType: string,
  fileBuffer: Buffer
): Promise<DriveUploadResult> {
  const res = await fetch(scriptUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      secret: process.env.GOOGLE_DRIVE_APPS_SCRIPT_SECRET || "",
      rootFolderId: process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID || "",
      folderName: courseFolderName,
      fileName,
      mimeType: mimeType || "application/octet-stream",
      base64: fileBuffer.toString("base64"),
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Apps Script Google Drive error (${res.status}): ${text}`);
  }

  const data = (await res.json()) as {
    ok?: boolean;
    error?: string;
    fileId?: string;
    webViewLink?: string;
  };
  if (!data.ok || !data.fileId) {
    throw new Error(data.error || "Apps Script tidak mengembalikan fileId Google Drive.");
  }

  return {
    fileId: data.fileId,
    webViewLink:
      data.webViewLink || `https://drive.google.com/file/d/${data.fileId}/view`,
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

    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    const assessmentId = String(formData.get("assessmentId") || "").trim();
    const courseId = String(formData.get("courseId") || "").trim();
    const notes = String(formData.get("notes") || "").trim();
    const groupIdRaw = String(formData.get("groupId") || "").trim();
    const groupId = groupIdRaw || null;

    if (!file || !assessmentId || !courseId) {
      return NextResponse.json(
        { error: "File, assessmentId, dan courseId wajib diisi." },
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

    // Validasi batas maksimal ukuran file yang ditentukan Dosen (maks aman server 4 MB)
    const maxFileMb = Math.min(4, Math.max(0.5, Number(assessment.max_file_size_mb) || 4));
    if (file.size > maxFileMb * 1024 * 1024) {
      const actualMb = (file.size / (1024 * 1024)).toFixed(2);
      return NextResponse.json(
        {
          error: `Ukuran file terlalu besar (${actualMb} MB). Batas maksimal penugasan ini adalah ${maxFileMb} MB.`,
        },
        { status: 413 }
      );
    }

    // Jika mode kelompok, semua anggota kelompok (ketua maupun anggota) boleh mengupload.
    // Namun jika salah satu anggota kelompok sudah mengupload, anggota lain tidak perlu/tidak boleh upload ganda.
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
              "Penugasan ini bertipe Kelompok. Anda belum terdaftar sebagai anggota kelompok mana pun pada penugasan ini.",
          },
          { status: 403 }
        );
      }

      // Cek apakah anggota lain dalam kelompok ini sudah mengupload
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

    const arrayBuf = await file.arrayBuffer();
    const fileBuffer = Buffer.from(arrayBuf);
    const safeMimeType =
      !file.type || file.type.startsWith("application/vnd.google-apps.")
        ? "application/octet-stream"
        : file.type;
    const courseFolderName = `${course.code} - ${course.name}`;
    const prefixName = resolvedGroupId
      ? `[${groupLabel}]`
      : `[${profile?.nim || profile?.full_name || "Mhs"}]`;
    const driveFileName = `${prefixName}_${assessment.title.slice(0, 40)}_${file.name}`;

    // Upload langsung ke Google Drive (TIDAK disimpan di Supabase Storage)
    let driveResult: DriveUploadResult;
    if (process.env.GOOGLE_DRIVE_APPS_SCRIPT_URL) {
      driveResult = await uploadViaAppsScript(
        process.env.GOOGLE_DRIVE_APPS_SCRIPT_URL,
        courseFolderName,
        driveFileName,
        safeMimeType,
        fileBuffer
      );
    } else if (
      process.env.GOOGLE_DRIVE_CLIENT_ID &&
      process.env.GOOGLE_DRIVE_CLIENT_SECRET &&
      process.env.GOOGLE_DRIVE_REFRESH_TOKEN
    ) {
      const token = await getOAuthAccessToken();
      driveResult = await uploadViaDriveApi(
        token,
        courseFolderName,
        driveFileName,
        file.type,
        fileBuffer
      );
    } else if (
      process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL &&
      process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY
    ) {
      const token = await getServiceAccountAccessToken();
      driveResult = await uploadViaDriveApi(
        token,
        courseFolderName,
        driveFileName,
        file.type,
        fileBuffer
      );
    } else {
      return NextResponse.json(
        {
          error:
            "Integrasi Google Drive belum dikonfigurasi pada Environment Variables Vercel/Server. Tambahkan GOOGLE_DRIVE_APPS_SCRIPT_URL (atau kredensial OAuth2 Google Drive) agar file langsung masuk ke Google Drive Anda.",
        },
        { status: 503 }
      );
    }

    // Ekstrak teks dokumen untuk acuan koreksi Essay AI Gemini (tidak menyimpan file biner di Supabase)
    const extractedText = extractTextFromBuffer(fileBuffer, file.name, file.type);

    const { data: saved, error: dbErr } = await admin
      .from("assignment_submissions")
      .upsert(
        {
          assessment_id: assessmentId,
          student_id: user.id,
          group_id: resolvedGroupId,
          file_url: driveResult.webViewLink,
          file_name: file.name,
          drive_file_id: driveResult.fileId,
          extracted_text: extractedText || null,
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

    return NextResponse.json({
      ok: true,
      submission: saved,
      driveFolder: courseFolderName,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Terjadi kesalahan upload Google Drive.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
