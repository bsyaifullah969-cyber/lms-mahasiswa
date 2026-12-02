import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import AdminUsersClient from "@/components/AdminUsersClient";
import type { Profile } from "@/types/database";

export default async function AdminUsersPage() {
  await requireProfile(["super_admin"]);
  const supabase = await createClient();

  const { data: users } = await supabase
    .from("profiles")
    .select("*")
    .order("created_at", { ascending: false });

  return <AdminUsersClient initialUsers={(users as Profile[]) || []} />;
}
