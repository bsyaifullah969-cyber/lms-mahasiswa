import { notFound, redirect } from "next/navigation";
import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import QuestionsManagerClient from "@/components/QuestionsManagerClient";
import type { Assessment, Question } from "@/types/database";

export default async function QuestionsManagerPage({
  params,
}: {
  params: Promise<{ id: string; assessmentId: string }>;
}) {
  const { id: courseId, assessmentId } = await params;
  const profile = await requireProfile(["super_admin", "dosen"]);
  const supabase = await createClient();

  const { data: course } = await supabase
    .from("courses")
    .select("id, name, code, dosen_id, course_dosens(dosen_id)")
    .eq("id", courseId)
    .single();

  if (!course) notFound();
  const isCoDosen = Array.isArray(course.course_dosens)
    ? course.course_dosens.some((cd: { dosen_id: string }) => cd.dosen_id === profile.id)
    : false;
  if (profile.role === "dosen" && course.dosen_id !== profile.id && !isCoDosen) {
    redirect(`/courses/${courseId}`);
  }

  const { data: assessment } = await supabase
    .from("assessments")
    .select("*")
    .eq("id", assessmentId)
    .eq("course_id", courseId)
    .single();

  if (!assessment) notFound();

  const { data: questions } = await supabase
    .from("questions")
    .select("*")
    .eq("assessment_id", assessmentId)
    .order("order_index", { ascending: true })
    .order("created_at", { ascending: true });

  return (
    <QuestionsManagerClient
      courseId={courseId}
      courseName={`${course.code} - ${course.name}`}
      assessment={assessment as Assessment}
      initialQuestions={(questions as Question[]) || []}
    />
  );
}
