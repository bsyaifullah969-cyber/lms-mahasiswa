-- Migration v14: Performance Indexes (100% non-destructive, tidak mengubah atau menghapus data)
CREATE INDEX IF NOT EXISTS idx_enrollments_course_id ON public.enrollments(course_id);
CREATE INDEX IF NOT EXISTS idx_enrollments_student_id ON public.enrollments(student_id);
CREATE INDEX IF NOT EXISTS idx_materials_course_id ON public.materials(course_id);
CREATE INDEX IF NOT EXISTS idx_assessments_course_id ON public.assessments(course_id);
CREATE INDEX IF NOT EXISTS idx_assessments_due_date ON public.assessments(due_date);
CREATE INDEX IF NOT EXISTS idx_questions_assessment_id ON public.questions(assessment_id);
CREATE INDEX IF NOT EXISTS idx_quiz_attempts_assessment_student ON public.quiz_attempts(assessment_id, student_id);
CREATE INDEX IF NOT EXISTS idx_quiz_attempts_student_id ON public.quiz_attempts(student_id);
CREATE INDEX IF NOT EXISTS idx_quiz_answers_attempt_id ON public.quiz_answers(attempt_id);
CREATE INDEX IF NOT EXISTS idx_assignment_submissions_assessment_id ON public.assignment_submissions(assessment_id);
CREATE INDEX IF NOT EXISTS idx_assignment_submissions_group_id ON public.assignment_submissions(group_id);
CREATE INDEX IF NOT EXISTS idx_network_lab_submissions_assessment_student ON public.network_lab_submissions(assessment_id, student_id);
CREATE INDEX IF NOT EXISTS idx_assessment_groups_assessment_id ON public.assessment_groups(assessment_id);
CREATE INDEX IF NOT EXISTS idx_assessment_group_members_group_id ON public.assessment_group_members(group_id);
CREATE INDEX IF NOT EXISTS idx_assessment_group_members_student_id ON public.assessment_group_members(student_id);
CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles(role);
