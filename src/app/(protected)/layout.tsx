import AppShell from "@/components/AppShell";
import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { AppSettings } from "@/types/database";

export default async function ProtectedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const profile = await requireProfile();
  const supabase = await createClient();

  let academicSettings: AppSettings = {
    id: "active",
    academic_year: "2025/2026",
    semester_type: "Ganjil",
    updated_at: new Date().toISOString(),
    updated_by: null,
  };

  try {
    const { data } = await supabase
      .from("app_settings")
      .select("*")
      .eq("id", "active")
      .maybeSingle();
    if (data) {
      academicSettings = data as AppSettings;
    }
  } catch {
    // fallback if migration_v7 has not been executed yet
  }

  return (
    <AppShell profile={profile} initialAcademicSettings={academicSettings}>
      {children}
    </AppShell>
  );
}
