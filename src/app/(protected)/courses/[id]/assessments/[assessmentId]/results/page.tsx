import { notFound, redirect } from "next/navigation";
import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import AssessmentResultsClient from "@/components/AssessmentResultsClient";
import type {
  Assessment,
  AssignmentSubmission,
  Question,
  QuizAnswer,
  QuizAttempt,
} from "@/types/database";

export default async function AssessmentResultsPage({
  params,
}: {
  params: Promise<{ id: string; assessmentId: string }>;
}) {
  const { id: courseId, assessmentId } = await params;
  const profile = await requireProfile(["super_admin", "dosen"]);
  const supabase = await createClient();

  const { data: course } = await supabase
    .from("courses")
    .select("id, code, name, dosen_id")
    .eq("id", courseId)
    .single();

  if (!course) notFound();
  if (profile.role === "dosen" && course.dosen_id !== profile.id) {
    redirect(`/courses/${courseId}`);
  }

  const { data: assessment } = await supabase
    .from("assessments")
    .select("*")
    .eq("id", assessmentId)
    .eq("course_id", courseId)
    .single();

  if (!assessment) notFound();

  if (assessment.type === "quiz") {
    const [{ data: attempts }, { data: questions }] = await Promise.all([
      supabase
        .from("quiz_attempts")
        .select("*, student:profiles!quiz_attempts_student_id_fkey(*)")
        .eq("assessment_id", assessmentId)
        .order("started_at", { ascending: false }),
      supabase
        .from("questions")
        .select("*")
        .eq("assessment_id", assessmentId)
        .order("order_index", { ascending: true }),
    ]);

    const attemptIds = (attempts || []).map((a) => a.id);
    let answers: QuizAnswer[] = [];
    if (attemptIds.length > 0) {
      const { data: ansData } = await supabase
        .from("quiz_answers")
        .select("*")
        .in("attempt_id", attemptIds);
      answers = (ansData as QuizAnswer[]) || [];
    }

    return (
      <AssessmentResultsClient
        courseId={courseId}
        courseName={`${course.code} - ${course.name}`}
        assessment={assessment as Assessment}
        initialAttempts={(attempts as QuizAttempt[]) || []}
        questions={(questions as Question[]) || []}
        initialAnswers={answers}
        initialSubmissions={[]}
      />
    );
  } else {
    const { data: submissions } = await supabase
      .from("assignment_submissions")
      .select("*, student:profiles!assignment_submissions_student_id_fkey(*)")
      .eq("assessment_id", assessmentId)
      .order("submitted_at", { ascending: false });

    return (
      <AssessmentResultsClient
        courseId={courseId}
        courseName={`${course.code} - ${course.name}`}
        assessment={assessment as Assessment}
        initialAttempts={[]}
        questions={[]}
        initialAnswers={[]}
        initialSubmissions={(submissions as AssignmentSubmission[]) || []}
      />
    );
  }
}
