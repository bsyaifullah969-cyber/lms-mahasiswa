import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Profile, UserRole } from "@/types/database";

export const PROFILE_PUBLIC_COLUMNS =
  "id, email, full_name, role, nim, prodi, kelas, angkatan, is_active, created_at";

const PROFILE_SESSION_COLUMNS =
  "id, email, full_name, role, nim, prodi, kelas, angkatan, is_active, created_at, face_photo_url";

// Memoized per-request via React.cache() agar layout.tsx & page.tsx hanya query Supabase 1x!
export const getCurrentProfile = cache(async (): Promise<Profile | null> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  const { data: profile } = await supabase
    .from("profiles")
    .select(PROFILE_SESSION_COLUMNS)
    .eq("id", user.id)
    .single();

  if (!profile) return null;
  if (profile.is_active === false) {
    await supabase.auth.signOut();
    return null;
  }

  return profile as Profile;
});

// Khusus halaman ujian & Foto Profile yang membutuhkan face_embedding & face_training_samples
export const getCurrentProfileWithFace = cache(async (): Promise<Profile | null> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  const { data: profile } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .single();

  if (!profile) return null;
  if (profile.is_active === false) {
    await supabase.auth.signOut();
    return null;
  }

  return profile as Profile;
});

export async function requireProfile(allowedRoles?: UserRole[]): Promise<Profile> {
  const profile = await getCurrentProfile();
  if (!profile) {
    redirect("/login");
  }
  if (allowedRoles && !allowedRoles.includes(profile.role)) {
    redirect("/dashboard");
  }
  return profile;
}

export async function requireProfileWithFace(
  allowedRoles?: UserRole[]
): Promise<Profile> {
  const profile = await getCurrentProfileWithFace();
  if (!profile) {
    redirect("/login");
  }
  if (allowedRoles && !allowedRoles.includes(profile.role)) {
    redirect("/dashboard");
  }
  return profile;
}

export function roleLabel(role: UserRole): string {
  switch (role) {
    case "super_admin":
      return "Super Admin";
    case "dosen":
      return "Dosen";
    case "mahasiswa":
      return "Mahasiswa";
  }
}
