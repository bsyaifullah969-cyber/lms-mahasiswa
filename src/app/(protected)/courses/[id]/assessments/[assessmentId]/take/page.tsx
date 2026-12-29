import { notFound, redirect } from "next/navigation";
import { requireProfileWithFace } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import QuizTakerClient from "@/components/QuizTakerClient";
import type { Assessment, Question, QuizAttempt } from "@/types/database";

export default async function TakeQuizPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; assessmentId: string }>;
  searchParams: Promise<{ preview?: string }>;
}) {
  const { id: courseId, assessmentId } = await params;
  const { preview } = await searchParams;
  const profile = await requireProfileWithFace();
  const supabase = await createClient();

  const { data: assessment } = await supabase
    .from("assessments")
    .select("*")
    .eq("id", assessmentId)
    .eq("course_id", courseId)
    .single();

  if (!assessment || assessment.type !== "quiz") {
    notFound();
  }

  const isTestMode =
    preview === "true" && (profile.role === "dosen" || profile.role === "super_admin");

  // Jika bukan mode testing dosen, cek apakah ujian sudah dimulai (is_published), due date & batas kesempatan
  if (!isTestMode) {
    if (!assessment.is_published) {
      redirect(`/courses/${courseId}`);
    }
    if (new Date(assessment.due_date) < new Date()) {
      redirect(`/courses/${courseId}`);
    }

    const [{ count: submittedCount }, { data: extraRec }] = await Promise.all([
      supabase
        .from("quiz_attempts")
        .select("id", { count: "exact", head: true })
        .eq("assessment_id", assessmentId)
        .eq("student_id", profile.id)
        .eq("status", "submitted")
        .eq("is_test_attempt", false),
      supabase
        .from("quiz_extra_attempts")
        .select("extra_attempts")
        .eq("assessment_id", assessmentId)
        .eq("student_id", profile.id)
        .maybeSingle(),
    ]);

    const allowedAttempts =
      (assessment.max_attempts || 1) + (extraRec?.extra_attempts || 0);

    if ((submittedCount || 0) >= allowedAttempts) {
      redirect(`/courses/${courseId}`);
    }
  }

  const { data: questions } = await supabase
    .from("questions")
    .select("*")
    .eq("assessment_id", assessmentId)
    .order("order_index", { ascending: true })
    .order("created_at", { ascending: true });

  // Cek apakah ada attempt in_progress (khusus mahasiswa)
  let existingAttempt: QuizAttempt | null = null;
  if (!isTestMode) {
    const { data: inProgress } = await supabase
      .from("quiz_attempts")
      .select("*")
      .eq("assessment_id", assessmentId)
      .eq("student_id", profile.id)
      .eq("status", "in_progress")
      .eq("is_test_attempt", false)
      .maybeSingle();
    existingAttempt = inProgress as QuizAttempt | null;
  }

  return (
    <QuizTakerClient
      courseId={courseId}
      profile={profile}
      assessment={assessment as Assessment}
      questions={(questions as Question[]) || []}
      isTestMode={isTestMode}
      existingAttempt={existingAttempt}
    />
  );
}
