import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  evaluateMultiAngleSimilarity,
  type FaceTrainingSamples,
} from "@/lib/faceMath";

/**
 * Backend API: Verifikasi wajah live mahasiswa terhadap data training multi-sudut
 * (foto upload + kalibrasi depan, kiri, kanan) yang tersimpan di backend.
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
    const { embedding }: { embedding?: number[] } = body;

    if (!Array.isArray(embedding) || embedding.length < 10) {
      return NextResponse.json({ error: "Embedding wajah tidak valid." }, { status: 400 });
    }

    const admin = createAdminClient();
    const { data: prof } = await admin
      .from("profiles")
      .select("face_embedding, face_training_samples")
      .eq("id", user.id)
      .single();

    const storedSamples: FaceTrainingSamples = {
      ...(prof?.face_training_samples || {}),
      uploaded:
        (prof?.face_training_samples as FaceTrainingSamples | null)?.uploaded ||
        (Array.isArray(prof?.face_embedding) ? (prof.face_embedding as number[]) : null),
    };

    const result = evaluateMultiAngleSimilarity(storedSamples, embedding);

    return NextResponse.json({
      ok: true,
      matched: result.similarity >= 70,
      similarity: result.similarity,
      bestSource: result.bestSource,
      photoSimilarity: result.photoSimilarity,
      liveAngleSimilarity: result.liveAngleSimilarity,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
