import { notFound } from "next/navigation";
import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import AssignmentSubmitClient from "@/components/AssignmentSubmitClient";
import type { Assessment, AssignmentSubmission } from "@/types/database";

export default async function AssignmentSubmitPage({
  params,
}: {
  params: Promise<{ id: string; assessmentId: string }>;
}) {
  const { id: courseId, assessmentId } = await params;
  const profile = await requireProfile();
  const supabase = await createClient();

  const { data: assessment } = await supabase
    .from("assessments")
    .select("*")
    .eq("id", assessmentId)
    .eq("course_id", courseId)
    .single();

  if (!assessment || assessment.type !== "assignment") {
    notFound();
  }

  const { data: existing } = await supabase
    .from("assignment_submissions")
    .select("*")
    .eq("assessment_id", assessmentId)
    .eq("student_id", profile.id)
    .maybeSingle();

  return (
    <AssignmentSubmitClient
      courseId={courseId}
      profile={profile}
      assessment={assessment as Assessment}
      existingSubmission={(existing as AssignmentSubmission) || null}
    />
  );
}
