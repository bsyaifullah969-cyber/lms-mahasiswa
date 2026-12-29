import { requireProfileWithFace } from "@/lib/auth";
import StudentFacePhotoClient from "@/components/StudentFacePhotoClient";

export default async function FaceProfilePage() {
  const profile = await requireProfileWithFace();
  return <StudentFacePhotoClient profile={profile} />;
}
