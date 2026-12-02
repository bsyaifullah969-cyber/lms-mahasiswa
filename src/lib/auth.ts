import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Profile, UserRole } from "@/types/database";

export async function getCurrentProfile(): Promise<Profile | null> {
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
}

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
