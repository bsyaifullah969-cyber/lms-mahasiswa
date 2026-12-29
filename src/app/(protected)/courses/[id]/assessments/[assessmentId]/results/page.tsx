import { notFound, redirect } from "next/navigation";
import { PROFILE_PUBLIC_COLUMNS, requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import AssessmentResultsClient from "@/components/AssessmentResultsClient";
import type {
  Assessment,
  AssessmentGroup,
  AssignmentSubmission,
  NetworkLabSubmission,
  Profile,
  Question,
  QuizAnswer,
  QuizAttempt,
  QuizExtraAttempt,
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
    .select("id, code, name, dosen_id, course_dosens(dosen_id)")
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

  if (assessment.type === "quiz") {
    const [{ data: attempts }, { data: questions }, { data: extraAttempts }, { data: courseAsmts }] =
      await Promise.all([
        supabase
          .from("quiz_attempts")
          .select(`*, student:profiles!quiz_attempts_student_id_fkey(${PROFILE_PUBLIC_COLUMNS})`)
          .eq("assessment_id", assessmentId)
          .order("started_at", { ascending: false }),
        supabase
          .from("questions")
          .select("*")
          .eq("assessment_id", assessmentId)
          .order("order_index", { ascending: true }),
        supabase
          .from("quiz_extra_attempts")
          .select("*")
          .eq("assessment_id", assessmentId),
        supabase
          .from("assessments")
          .select("*")
          .eq("course_id", courseId)
          .eq("type", "assignment")
          .order("created_at", { ascending: false }),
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
        currentUserId={profile.id}
        assessment={assessment as Assessment}
        initialAttempts={(attempts as QuizAttempt[]) || []}
        initialExtraAttempts={(extraAttempts as QuizExtraAttempt[]) || []}
        questions={(questions as Question[]) || []}
        initialAnswers={answers}
        initialSubmissions={[]}
        initialLabSubmissions={[]}
        courseAssignments={(courseAsmts as Assessment[]) || []}
      />
    );
  } else if (assessment.type === "network_lab" || assessment.type === "diagram_lab") {
    const { data: labSubmissions } = await supabase
      .from("network_lab_submissions")
      .select(`*, student:profiles!network_lab_submissions_student_id_fkey(${PROFILE_PUBLIC_COLUMNS})`)
      .eq("assessment_id", assessmentId)
      .order("last_saved_at", { ascending: false });

    return (
      <AssessmentResultsClient
        courseId={courseId}
        courseName={`${course.code} - ${course.name}`}
        currentUserId={profile.id}
        assessment={assessment as Assessment}
        initialAttempts={[]}
        initialExtraAttempts={[]}
        questions={[]}
        initialAnswers={[]}
        initialSubmissions={[]}
        initialLabSubmissions={(labSubmissions as NetworkLabSubmission[]) || []}
      />
    );
  } else {
    const [{ data: submissions }, { data: groupRows }, { data: enrollRows }] =
      await Promise.all([
        supabase
          .from("assignment_submissions")
          .select(
            `id, assessment_id, student_id, group_id, file_url, file_name, drive_file_id, notes, submitted_at, grade, feedback, student:profiles!assignment_submissions_student_id_fkey(${PROFILE_PUBLIC_COLUMNS})`
          )
          .eq("assessment_id", assessmentId)
          .order("submitted_at", { ascending: false }),
        supabase
          .from("assessment_groups")
          .select(
            `*, leader:profiles!assessment_groups_leader_id_fkey(${PROFILE_PUBLIC_COLUMNS}), members:assessment_group_members(*, student:profiles!assessment_group_members_student_id_fkey(${PROFILE_PUBLIC_COLUMNS}))`
          )
          .eq("assessment_id", assessmentId)
          .order("created_at", { ascending: true }),
        supabase
          .from("enrollments")
          .select(`student:profiles!enrollments_student_id_fkey(${PROFILE_PUBLIC_COLUMNS})`)
          .eq("course_id", courseId),
      ]);

    const enrolledStudents = (
      (enrollRows || []) as unknown as { student: Profile | null }[]
    )
      .map((r) => r.student)
      .filter((s): s is Profile => !!s);

    return (
      <AssessmentResultsClient
        courseId={courseId}
        courseName={`${course.code} - ${course.name}`}
        currentUserId={profile.id}
        assessment={assessment as Assessment}
        initialAttempts={[]}
        initialExtraAttempts={[]}
        questions={[]}
        initialAnswers={[]}
        initialSubmissions={(submissions as unknown as AssignmentSubmission[]) || []}
        initialLabSubmissions={[]}
        initialGroups={(groupRows as unknown as AssessmentGroup[]) || []}
        enrolledStudents={enrolledStudents}
      />
    );
  }
}
