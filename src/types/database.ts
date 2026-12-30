export type UserRole = "super_admin" | "dosen" | "mahasiswa";
export type AssessmentType = "quiz" | "assignment" | "network_lab" | "diagram_lab";
export type QuestionType =
  | "multiple_choice"
  | "essay"
  | "cisco_sim"
  | "diagram_sim"
  | "ai_trap_essay";

export interface AppSettings {
  id: string;
  academic_year: string;
  semester_type: "Ganjil" | "Genap";
  updated_at: string;
  updated_by: string | null;
}

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  nim: string | null;
  prodi: string | null;
  kelas: string | null;
  angkatan?: string | null;
  face_photo_url?: string | null;
  face_embedding?: number[] | null;
  face_training_samples?: {
    uploaded?: number[] | null;
    front?: number[] | null;
    left?: number[] | null;
    right?: number[] | null;
    trained_at?: string;
  } | null;
  role: UserRole;
  is_active: boolean;
  created_at: string;
}

export interface CourseDosen {
  id?: string;
  course_id?: string;
  dosen_id: string;
  dosen?: Pick<Profile, "id" | "full_name" | "email"> | null;
}

export interface Course {
  id: string;
  code: string;
  name: string;
  kelas: string;
  description: string | null;
  semester: string | null;
  dosen_id: string | null;
  enable_network_sim: boolean;
  created_at: string;
  dosen?: Pick<Profile, "id" | "full_name" | "email"> | null;
  course_dosens?: CourseDosen[];
}

export interface Enrollment {
  id: string;
  course_id: string;
  student_id: string;
  enrolled_at: string;
  student?: Profile;
}

export interface Material {
  id: string;
  course_id: string;
  title: string;
  description: string | null;
  content: string | null;
  file_url: string | null;
  file_name: string | null;
  external_url: string | null;
  created_by: string | null;
  created_at: string;
}

export interface Assessment {
  id: string;
  course_id: string;
  title: string;
  description: string | null;
  type: AssessmentType;
  due_date: string;
  duration_minutes: number | null;
  mc_seconds?: number | null;
  essay_seconds?: number | null;
  max_attempts: number;
  is_published: boolean;
  shuffle_questions?: boolean;
  require_camera?: boolean;
  require_remote_check?: boolean;
  submission_mode?: "individual" | "group";
  reference_assessment_id?: string | null;
  grading_rubric?: string | null;
  max_file_size_mb?: number | null;
  lab_instructions?: string | null;
  initial_topology?: NetworkTopology | null;
  created_by: string | null;
  created_at: string;
}

export type DiagramKind = "flowchart" | "activity" | "usecase" | "erd";

export type DiagramShapeType =
  | "text_label"
  | "fc_terminator"
  | "fc_process"
  | "fc_decision"
  | "fc_io"
  | "fc_document"
  | "act_initial"
  | "act_final"
  | "act_action"
  | "act_decision"
  | "act_fork"
  | "act_swimlane"
  | "uc_actor"
  | "uc_usecase"
  | "uc_system"
  | "erd_entity"
  | "erd_weak_entity"
  | "erd_attribute"
  | "erd_key_attribute"
  | "erd_relationship";

export interface DiagramNode {
  id: string;
  shape: DiagramShapeType;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  fill?: string;
}

export type DiagramAnchor = "top" | "right" | "bottom" | "left";

export interface DiagramEdge {
  id: string;
  sourceId: string;
  targetId: string;
  label?: string;
  style?: "solid" | "dashed";
  arrow?: "end" | "none" | "both";
  routing?: "orthogonal" | "straight";
  sourceAnchor?: DiagramAnchor;
  targetAnchor?: DiagramAnchor;
  bendOffset?: number;
}

export interface DiagramData {
  kind: DiagramKind;
  nodes: DiagramNode[];
  edges: DiagramEdge[];
  mxXml?: string;
}

export type NetDeviceType =
  | "pc"
  | "laptop"
  | "phone"
  | "switch"
  | "router"
  | "server"
  | "ap";

export interface NetInterface {
  name: string; // e.g. fa0/0, fa0/1
  ip: string;
  mask: string;
  up: boolean;
}

export interface DhcpConfig {
  enabled: boolean;
  startIp: string;
  mask: string;
  gateway: string;
  dnsServer?: string;
}

export interface RouterDhcpPool {
  name: string;
  network: string;
  mask: string;
  defaultRouter: string;
  dnsServer?: string;
}

export interface DhcpExcludedRange {
  start: string;
  end: string;
}

export interface NetNode {
  id: string;
  type: NetDeviceType;
  label: string;
  x: number;
  y: number;
  ipMode?: "static" | "dhcp";
  ip: string;
  mask: string;
  gateway: string;
  dns?: string;
  interfaces?: NetInterface[]; // khusus router
  dhcpConfig?: DhcpConfig; // khusus server
  dhcpPools?: RouterDhcpPool[]; // khusus router CLI (ip dhcp pool)
  dhcpExcluded?: DhcpExcludedRange[]; // khusus router CLI (ip dhcp excluded-address)
}

export interface NetLink {
  id: string;
  sourceId: string;
  targetId: string;
  sourcePort?: string;
  targetPort?: string;
  cableType: "straight" | "crossover" | "wireless";
}

export interface NetworkTopology {
  nodes: NetNode[];
  links: NetLink[];
  cliHistory?: Record<string, string[]>;
  cliCommands?: Record<string, string[]>;
}

export interface NetworkLabSubmission {
  id: string;
  assessment_id: string;
  student_id: string;
  topology: NetworkTopology;
  ping_logs: { timestamp: string; source: string; target: string; success: boolean; detail: string }[];
  status: "draft" | "submitted";
  tab_switch_count: number;
  total_away_seconds: number;
  activity_logs: ActivityLogEntry[];
  grade: number | null;
  feedback: string | null;
  last_saved_at: string;
  submitted_at: string | null;
  student?: Profile;
}

export interface QuizExtraAttempt {
  id: string;
  assessment_id: string;
  student_id: string;
  extra_attempts: number;
  granted_by: string | null;
  updated_at: string;
}

export interface QuestionOption {
  key: string;
  text: string;
}

export interface Question {
  id: string;
  assessment_id: string;
  type: QuestionType;
  question_text: string;
  options: QuestionOption[];
  correct_option: string | null;
  reference_answer?: string | null;
  points: number;
  time_limit_seconds?: number | null;
  order_index: number;
  created_at: string;
}

export interface ActivityLogEntry {
  event:
    | "tab_hidden"
    | "window_blur"
    | "tab_returned"
    | "split_screen"
    | "fullscreen_exit"
    | "paste_blocked"
    | "face_missing"
    | "face_mismatch"
    | "looking_down"
    | "phone_detected"
    | "camera_off"
    | "ai_agent_detected"
    | "quiz_started"
    | "quiz_submitted";
  timestamp: string;
  detail?: string;
  away_seconds?: number;
  webcam_snapshot?: string;
  screen_snapshot?: string;
}

export interface QuizAttempt {
  id: string;
  assessment_id: string;
  student_id: string;
  started_at: string;
  submitted_at: string | null;
  status: "in_progress" | "submitted";
  auto_score: number;
  manual_score: number;
  total_score: number;
  max_score: number;
  tab_switch_count: number;
  total_away_seconds: number;
  penalty_points: number;
  penalty_approved: boolean;
  penalty_approved_at: string | null;
  activity_logs: ActivityLogEntry[];
  is_test_attempt: boolean;
  student?: Profile;
}

export interface QuizAnswer {
  id: string;
  attempt_id: string;
  question_id: string;
  selected_option: string | null;
  essay_answer: string | null;
  is_correct: boolean | null;
  points_awarded: number;
  ai_feedback?: string | null;
  question?: Question;
}

export interface AssessmentGroupMember {
  id: string;
  group_id: string;
  student_id: string;
  joined_at: string;
  student?: Profile;
}

export interface AssessmentGroup {
  id: string;
  assessment_id: string;
  name: string;
  leader_id: string;
  created_at: string;
  leader?: Profile;
  members?: AssessmentGroupMember[];
}

export interface AssignmentSubmission {
  id: string;
  assessment_id: string;
  student_id: string;
  group_id?: string | null;
  file_url: string;
  file_name: string;
  drive_file_id?: string | null;
  extracted_text?: string | null;
  notes: string | null;
  submitted_at: string;
  grade: number | null;
  feedback: string | null;
  student?: Profile;
  group?: AssessmentGroup | null;
}
