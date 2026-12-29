import AppShell from "@/components/AppShell";
import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { AppSettings } from "@/types/database";

export default async function ProtectedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = await createClient();

  const [profile, settingsRes] = await Promise.all([
    requireProfile(),
    supabase.from("app_settings").select("*").eq("id", "active").maybeSingle(),
  ]);

  const academicSettings: AppSettings =
    (settingsRes.data as AppSettings | null) || {
      id: "active",
      academic_year: "2025/2026",
      semester_type: "Ganjil",
      updated_at: new Date().toISOString(),
      updated_by: null,
    };

  return (
    <AppShell profile={profile} initialAcademicSettings={academicSettings}>
      {children}
    </AppShell>
  );
}
