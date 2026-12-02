import { requireProfile } from "@/lib/auth";
import AccountSettingsClient from "@/components/AccountSettingsClient";

export default async function SettingsPage() {
  const profile = await requireProfile();
  return <AccountSettingsClient profile={profile} />;
}
