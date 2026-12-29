import { notFound, redirect } from "next/navigation";
import { requireProfileWithFace } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import NetworkSimulatorClient from "@/components/NetworkSimulatorClient";
import type { Assessment, NetworkLabSubmission } from "@/types/database";

export default async function NetworkLabPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; assessmentId: string }>;
  searchParams: Promise<{ preview?: string; reviewStudentId?: string }>;
}) {
  const { id: courseId, assessmentId } = await params;
  const { preview, reviewStudentId } = await searchParams;
  const profile = await requireProfileWithFace();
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
  const canManage =
    profile.role === "super_admin" ||
    (profile.role === "dosen" && (course.dosen_id === profile.id || isCoDosen));

  const { data: assessment } = await supabase
    .from("assessments")
    .select("*")
    .eq("id", assessmentId)
    .eq("course_id", courseId)
    .single();

  if (!assessment || assessment.type !== "network_lab") {
    notFound();
  }

  let mode: "student" | "preview" | "review" = "student";
  let targetStudentId = profile.id;
  let reviewStudentName: string | undefined;

  if (canManage && reviewStudentId) {
    mode = "review";
    targetStudentId = reviewStudentId;
  } else if (canManage && (preview === "true" || profile.role !== "mahasiswa")) {
    mode = "preview";
  } else {
    // Mahasiswa: cek apakah sudah dipublikasikan
    if (!assessment.is_published) {
      redirect(`/courses/${courseId}`);
    }
  }

  let initialSubmission: NetworkLabSubmission | null = null;
  if (mode === "student" || mode === "review") {
    const { data: sub } = await supabase
      .from("network_lab_submissions")
      .select("*, student:profiles!network_lab_submissions_student_id_fkey(*)")
      .eq("assessment_id", assessmentId)
      .eq("student_id", targetStudentId)
      .maybeSingle();

    if (sub) {
      initialSubmission = sub as NetworkLabSubmission;
      const st = Array.isArray(sub.student) ? sub.student[0] : sub.student;
      reviewStudentName = st?.full_name;
    }
  }

  // Jika mahasiswa dan batas waktu aktif, sudah lewat due date & belum pernah mengumpulkan -> redirect
  const hasTimeLimit =
    assessment.duration_minutes !== null &&
    assessment.duration_minutes !== undefined &&
    assessment.duration_minutes > 0;
  if (
    mode === "student" &&
    hasTimeLimit &&
    new Date(assessment.due_date) < new Date() &&
    initialSubmission?.status !== "submitted"
  ) {
    redirect(`/courses/${courseId}`);
  }

  return (
    <NetworkSimulatorClient
      courseId={courseId}
      courseName={`${course.code} - ${course.name}`}
      profile={profile}
      assessment={assessment as Assessment}
      initialSubmission={initialSubmission}
      mode={mode}
      reviewStudentName={reviewStudentName}
    />
  );
}
