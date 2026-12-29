import { PROFILE_PUBLIC_COLUMNS, requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import GradesOverviewClient from "@/components/GradesOverviewClient";
import type {
  Assessment,
  AssignmentSubmission,
  Course,
  Enrollment,
  NetworkLabSubmission,
  Profile,
  QuizAttempt,
} from "@/types/database";

export default async function GradesPage() {
  const profile = await requireProfile();
  const supabase = await createClient();

  // RLS otomatis memfilter courses sesuai role:
  // - super_admin: semua matakuliah
  // - dosen: semua matakuliah yang diampu (termasuk course_dosens)
  // - mahasiswa: semua matakuliah yang diikuti
  const { data: coursesData } = await supabase
    .from("courses")
    .select("id, code, name, kelas, semester")
    .order("code", { ascending: true })
    .order("kelas", { ascending: true });

  const courses = (coursesData as Pick<Course, "id" | "code" | "name" | "kelas" | "semester">[]) || [];
  const courseIds = courses.map((c) => c.id);

  let assessments: Assessment[] = [];
  let students: Profile[] = [];
  let enrollments: Pick<Enrollment, "course_id" | "student_id">[] = [];
  let attempts: QuizAttempt[] = [];
  let submissions: AssignmentSubmission[] = [];
  let labSubmissions: NetworkLabSubmission[] = [];

  if (courseIds.length > 0) {
    const [{ data: assessmentsData }, { data: enrollmentsData }] = await Promise.all([
      supabase
        .from("assessments")
        .select("id, course_id, title, type, due_date, is_published, submission_mode, created_at")
        .in("course_id", courseIds)
        .order("created_at", { ascending: true }),
      profile.role === "mahasiswa"
        ? supabase
            .from("enrollments")
            .select("course_id, student_id")
            .in("course_id", courseIds)
            .eq("student_id", profile.id)
        : supabase
            .from("enrollments")
            .select(
              `course_id, student_id, student:profiles!enrollments_student_id_fkey(${PROFILE_PUBLIC_COLUMNS})`
            )
            .in("course_id", courseIds),
    ]);

    assessments = (assessmentsData as Assessment[]) || [];

    if (profile.role === "mahasiswa") {
      students = [profile];
      enrollments =
        (enrollmentsData as Pick<Enrollment, "course_id" | "student_id">[]) || [];
    } else {
      const studentMap = new Map<string, Profile>();
      const enrollPairs: Pick<Enrollment, "course_id" | "student_id">[] = [];
      (enrollmentsData || []).forEach((row: Record<string, unknown>) => {
        const course_id = String(row.course_id);
        const student_id = String(row.student_id);
        enrollPairs.push({ course_id, student_id });
        const stRaw = row.student;
        const st = (Array.isArray(stRaw) ? stRaw[0] : stRaw) as Profile | undefined;
        if (st && st.id && !studentMap.has(st.id)) {
          studentMap.set(st.id, st);
        }
      });
      enrollments = enrollPairs;
      students = Array.from(studentMap.values()).sort((a, b) =>
        (a.nim || "").localeCompare(b.nim || "")
      );
    }

    const assessmentIds = assessments.map((a) => a.id);
    if (assessmentIds.length > 0) {
      const [{ data: attemptsData }, { data: submissionsData }, { data: labData }] =
        await Promise.all([
          supabase
            .from("quiz_attempts")
            .select(
              "id, assessment_id, student_id, status, total_score, max_score, submitted_at, is_test_attempt"
            )
            .in("assessment_id", assessmentIds)
            .eq("is_test_attempt", false)
            .eq("status", "submitted")
            .order("submitted_at", { ascending: false }),
          supabase
            .from("assignment_submissions")
            .select("id, assessment_id, student_id, group_id, grade, submitted_at")
            .in("assessment_id", assessmentIds),
          supabase
            .from("network_lab_submissions")
            .select("id, assessment_id, student_id, status, grade, submitted_at")
            .in("assessment_id", assessmentIds),
        ]);
      attempts = (attemptsData as unknown as QuizAttempt[]) || [];
      submissions = (submissionsData as unknown as AssignmentSubmission[]) || [];
      labSubmissions = (labData as unknown as NetworkLabSubmission[]) || [];
    }
  }

  return (
    <GradesOverviewClient
      profile={profile}
      courses={courses}
      assessments={assessments}
      students={students}
      enrollments={enrollments}
      attempts={attempts}
      submissions={submissions}
      labSubmissions={labSubmissions}
    />
  );
}
