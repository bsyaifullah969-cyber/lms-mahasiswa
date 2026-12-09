import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { type FaceTrainingSamples } from "@/lib/faceMath";

/**
 * Backend API: Menyimpan data training wajah multi-sudut (Depan, Kiri, Kanan)
 * yang diambil saat mahasiswa memulai ujian, lalu menggabungkannya dengan
 * data foto profil yang sudah diupload mahasiswa.
 */
export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const {
      front,
      left,
      right,
    }: {
      front?: number[];
      left?: number[];
      right?: number[];
    } = body;

    if (
      !Array.isArray(front) ||
      !Array.isArray(left) ||
      !Array.isArray(right) ||
      front.length < 10 ||
      left.length < 10 ||
      right.length < 10
    ) {
      return NextResponse.json(
        { error: "Data kalibrasi wajah (depan, kiri, kanan) belum lengkap." },
        { status: 400 }
      );
    }

    const admin = createAdminClient();
    const { data: prof } = await admin
      .from("profiles")
      .select("face_embedding, face_photo_url")
      .eq("id", user.id)
      .single();

    const uploadedVec =
      Array.isArray(prof?.face_embedding) && prof.face_embedding.length >= 10
        ? (prof.face_embedding as number[])
        : null;

    // Bangun dataset training gabungan (foto profile jika ada + 3 sudut pra-ujian: depan, kiri, kanan).
    // Tidak melakukan deteksi kemiripan di tahap ini — deteksi kemiripan baru dijalankan saat ujian dimulai.
    const trainingSamples: FaceTrainingSamples = {
      uploaded: uploadedVec,
      front,
      left,
      right,
      trained_at: new Date().toISOString(),
    };

    const { error: updErr } = await admin
      .from("profiles")
      .update({ face_training_samples: trainingSamples })
      .eq("id", user.id);

    if (updErr) {
      return NextResponse.json(
        { error: "Gagal menyimpan data training wajah di backend: " + updErr.message },
        { status: 500 }
      );
    }

    return NextResponse.json({
      ok: true,
      hasUploadedPhoto: !!uploadedVec,
      trainingSamples,
      message: uploadedVec
        ? "Data training siap (Foto Profile + 3 sudut pra-ujian). Verifikasi aktif saat ujian dimulai."
        : "Data training siap (3 sudut pra-ujian). Verifikasi aktif saat ujian dimulai.",
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
