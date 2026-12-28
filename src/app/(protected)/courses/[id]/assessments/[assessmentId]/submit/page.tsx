import { notFound } from "next/navigation";
import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import AssignmentSubmitClient from "@/components/AssignmentSubmitClient";
import type {
  Assessment,
  AssessmentGroup,
  AssignmentSubmission,
  Profile,
} from "@/types/database";

export default async function AssignmentSubmitPage({
  params,
}: {
  params: Promise<{ id: string; assessmentId: string }>;
}) {
  const { id: courseId, assessmentId } = await params;
  const profile = await requireProfile();
  const supabase = await createClient();

  const [{ data: assessment }, { data: course }] = await Promise.all([
    supabase
      .from("assessments")
      .select("*")
      .eq("id", assessmentId)
      .eq("course_id", courseId)
      .single(),
    supabase
      .from("courses")
      .select("id, code, name")
      .eq("id", courseId)
      .single(),
  ]);

  if (!assessment || assessment.type !== "assignment") {
    notFound();
  }

  let groups: AssessmentGroup[] = [];
  let enrolledStudents: Profile[] = [];
  let existingSubmission: AssignmentSubmission | null = null;

  if (assessment.submission_mode === "group") {
    const [{ data: groupRows }, { data: enrollRows }] = await Promise.all([
      supabase
        .from("assessment_groups")
        .select(
          "*, leader:profiles!assessment_groups_leader_id_fkey(*), members:assessment_group_members(*, student:profiles!assessment_group_members_student_id_fkey(*))"
        )
        .eq("assessment_id", assessmentId)
        .order("created_at", { ascending: true }),
      supabase
        .from("enrollments")
        .select("student:profiles!enrollments_student_id_fkey(*)")
        .eq("course_id", courseId),
    ]);

    groups = (groupRows as unknown as AssessmentGroup[]) || [];
    enrolledStudents = ((enrollRows || []) as unknown as { student: Profile | null }[])
      .map((r) => r.student)
      .filter((s): s is Profile => !!s);

    const myGroup = groups.find(
      (g) =>
        g.leader_id === profile.id ||
        (g.members || []).some((m) => m.student_id === profile.id)
    );

    if (myGroup) {
      const { data: grpSub } = await supabase
        .from("assignment_submissions")
        .select("*, student:profiles!assignment_submissions_student_id_fkey(*)")
        .eq("assessment_id", assessmentId)
        .or(`group_id.eq.${myGroup.id},student_id.eq.${myGroup.leader_id}`)
        .maybeSingle();
      existingSubmission = (grpSub as unknown as AssignmentSubmission) || null;
    }
  } else {
    const { data: existing } = await supabase
      .from("assignment_submissions")
      .select("*")
      .eq("assessment_id", assessmentId)
      .eq("student_id", profile.id)
      .maybeSingle();
    existingSubmission = (existing as AssignmentSubmission) || null;
  }

  return (
    <AssignmentSubmitClient
      courseId={courseId}
      courseName={course ? `${course.code} - ${course.name}` : ""}
      profile={profile}
      assessment={assessment as Assessment}
      existingSubmission={existingSubmission}
      initialGroups={groups}
      enrolledStudents={enrolledStudents}
    />
  );
}
