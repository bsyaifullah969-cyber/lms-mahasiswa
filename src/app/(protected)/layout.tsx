import AppShell from "@/components/AppShell";
import { requireProfile } from "@/lib/auth";
import { getCachedAcademicSettings } from "@/lib/settings";

export default async function ProtectedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [profile, academicSettings] = await Promise.all([
    requireProfile(),
    getCachedAcademicSettings(),
  ]);

  return (
    <AppShell profile={profile} initialAcademicSettings={academicSettings}>
      {children}
    </AppShell>
  );
}
