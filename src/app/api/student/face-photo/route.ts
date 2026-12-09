import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

const MAX_BYTES = 2 * 1024 * 1024; // Maksimal 2 MB
const ALLOWED_MIME = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const formData = await request.formData();
    const file = formData.get("file");
    const embeddingRaw = formData.get("embedding");

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "File foto wajib diunggah." }, { status: 400 });
    }

    if (file.size > MAX_BYTES) {
      return NextResponse.json(
        { error: "Ukuran foto melebihi batas maksimal 2 MB." },
        { status: 400 }
      );
    }

    if (!ALLOWED_MIME.has(file.type.toLowerCase())) {
      return NextResponse.json(
        { error: "Format foto harus JPG, PNG, atau WebP." },
        { status: 400 }
      );
    }

    let embedding: number[] | null = null;
    if (typeof embeddingRaw === "string" && embeddingRaw.trim().length > 0) {
      try {
        const parsed = JSON.parse(embeddingRaw);
        if (Array.isArray(parsed) && parsed.length >= 10) {
          embedding = parsed.map(Number);
        }
      } catch {
        return NextResponse.json(
          { error: "Data training wajah tidak valid." },
          { status: 400 }
        );
      }
    }

    const admin = createAdminClient();
    const bucketName = "face-photos";

    // Pastikan bucket face-photos tersedia (public agar dapat ditampilkan di profil & review dosen)
    const { data: buckets } = await admin.storage.listBuckets();
    if (!buckets?.some((b) => b.name === bucketName)) {
      await admin.storage.createBucket(bucketName, {
        public: true,
        fileSizeLimit: MAX_BYTES,
        allowedMimeTypes: ["image/jpeg", "image/png", "image/webp"],
      });
    }

    const ext =
      file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
    const storagePath = `${user.id}/reference_${Date.now()}.${ext}`;
    const arrayBuffer = await file.arrayBuffer();

    const { error: uploadErr } = await admin.storage
      .from(bucketName)
      .upload(storagePath, Buffer.from(arrayBuffer), {
        contentType: file.type,
        upsert: true,
      });

    if (uploadErr) {
      return NextResponse.json(
        { error: "Gagal mengunggah foto ke storage: " + uploadErr.message },
        { status: 500 }
      );
    }

    const { data: pub } = admin.storage.from(bucketName).getPublicUrl(storagePath);
    const facePhotoUrl = pub.publicUrl;

    const { error: updErr } = await admin
      .from("profiles")
      .update({
        face_photo_url: facePhotoUrl,
        face_embedding: embedding,
      })
      .eq("id", user.id);

    if (updErr) {
      return NextResponse.json(
        {
          error:
            "Gagal menyimpan data training wajah (pastikan migration_v8.sql sudah dijalankan): " +
            updErr.message,
        },
        { status: 500 }
      );
    }

    return NextResponse.json({
      message: "Foto wajah berhasil diunggah & data training wajah 3D tersimpan!",
      face_photo_url: facePhotoUrl,
      face_embedding: embedding,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Terjadi kesalahan server.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
