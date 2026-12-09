import { requireProfile } from "@/lib/auth";
import StudentFacePhotoClient from "@/components/StudentFacePhotoClient";

export default async function FaceProfilePage() {
  const profile = await requireProfile();
  return <StudentFacePhotoClient profile={profile} />;
}
