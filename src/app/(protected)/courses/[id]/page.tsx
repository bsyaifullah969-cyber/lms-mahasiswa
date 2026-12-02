import { notFound } from "next/navigation";
import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import CourseDetailClient from "@/components/CourseDetailClient";
import type {
  Assessment,
  AssignmentSubmission,
  Course,
  Enrollment,
  Material,
  NetworkLabSubmission,
  Profile,
  QuizAttempt,
  QuizExtraAttempt,
} from "@/types/database";

export default async function CourseDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const profile = await requireProfile();
  const supabase = await createClient();

  const { data: course } = await supabase
    .from("courses")
    .select(
      "*, dosen:profiles!courses_dosen_id_fkey(id, full_name, email), course_dosens(dosen_id, dosen:profiles!course_dosens_dosen_id_fkey(id, full_name, email))"
    )
    .eq("id", id)
    .single();

  if (!course) {
    notFound();
  }

  const isCoDosen = Array.isArray(course.course_dosens)
    ? course.course_dosens.some((cd: { dosen_id: string }) => cd.dosen_id === profile.id)
    : false;

  const canManage =
    profile.role === "super_admin" ||
    (profile.role === "dosen" && (course.dosen_id === profile.id || isCoDosen));

  const [
    { data: materials },
    { data: assessments },
    { data: enrollments },
    { data: allStudents },
    { data: managedCourses },
  ] = await Promise.all([
    supabase
      .from("materials")
      .select("*")
      .eq("course_id", id)
      .order("created_at", { ascending: false }),
    supabase
      .from("assessments")
      .select("*")
      .eq("course_id", id)
      .order("created_at", { ascending: true }),
    canManage
      ? supabase
          .from("enrollments")
          .select("*, student:profiles!enrollments_student_id_fkey(*)")
          .eq("course_id", id)
          .order("enrolled_at", { ascending: false })
      : Promise.resolve({ data: [] }),
    canManage
      ? supabase
          .from("profiles")
          .select("*")
          .eq("role", "mahasiswa")
          .order("nim", { ascending: true })
      : Promise.resolve({ data: [] }),
    canManage
      ? supabase
          .from("courses")
          .select("id, code, name, kelas, semester")
          .order("code")
      : Promise.resolve({ data: [] }),
  ]);

  const assessmentIds = (assessments || []).map((a) => a.id);
  let myAttempts: QuizAttempt[] = [];
  let mySubmissions: AssignmentSubmission[] = [];
  let myLabSubmissions: NetworkLabSubmission[] = [];
  let myExtraAttempts: QuizExtraAttempt[] = [];
  let courseAttempts: QuizAttempt[] = [];
  let courseSubmissions: AssignmentSubmission[] = [];
  let courseLabSubmissions: NetworkLabSubmission[] = [];

  if (assessmentIds.length > 0) {
    if (profile.role === "mahasiswa") {
      const [
        { data: attemptsData },
        { data: submissionsData },
        { data: extraData },
        { data: labData },
      ] = await Promise.all([
        supabase
          .from("quiz_attempts")
          .select("*")
          .in("assessment_id", assessmentIds)
          .eq("student_id", profile.id)
          .eq("is_test_attempt", false)
          .order("started_at", { ascending: false }),
        supabase
          .from("assignment_submissions")
          .select("*")
          .in("assessment_id", assessmentIds)
          .eq("student_id", profile.id),
        supabase
          .from("quiz_extra_attempts")
          .select("*")
          .in("assessment_id", assessmentIds)
          .eq("student_id", profile.id),
        supabase
          .from("network_lab_submissions")
          .select("*")
          .in("assessment_id", assessmentIds)
          .eq("student_id", profile.id),
      ]);
      myAttempts = (attemptsData as QuizAttempt[]) || [];
      mySubmissions = (submissionsData as AssignmentSubmission[]) || [];
      myExtraAttempts = (extraData as QuizExtraAttempt[]) || [];
      myLabSubmissions = (labData as NetworkLabSubmission[]) || [];
    } else if (canManage) {
      const [{ data: allAttempts }, { data: allSubmissions }, { data: allLabs }] =
        await Promise.all([
          supabase
            .from("quiz_attempts")
            .select("*")
            .in("assessment_id", assessmentIds)
            .eq("is_test_attempt", false)
            .eq("status", "submitted")
            .order("submitted_at", { ascending: false }),
          supabase
            .from("assignment_submissions")
            .select("*")
            .in("assessment_id", assessmentIds),
          supabase
            .from("network_lab_submissions")
            .select("*")
            .in("assessment_id", assessmentIds),
        ]);
      courseAttempts = (allAttempts as QuizAttempt[]) || [];
      courseSubmissions = (allSubmissions as AssignmentSubmission[]) || [];
      courseLabSubmissions = (allLabs as NetworkLabSubmission[]) || [];
    }
  }

  return (
    <CourseDetailClient
      profile={profile}
      course={course as Course}
      canManage={canManage}
      initialMaterials={(materials as Material[]) || []}
      initialAssessments={(assessments as Assessment[]) || []}
      initialEnrollments={(enrollments as Enrollment[]) || []}
      myAttempts={myAttempts}
      mySubmissions={mySubmissions}
      myLabSubmissions={myLabSubmissions}
      myExtraAttempts={myExtraAttempts}
      courseAttempts={courseAttempts}
      courseSubmissions={courseSubmissions}
      courseLabSubmissions={courseLabSubmissions}
      allStudents={(allStudents as Profile[]) || []}
      managedCourses={
        (managedCourses as Pick<Course, "id" | "code" | "name" | "kelas" | "semester">[]) || []
      }
    />
  );
}
