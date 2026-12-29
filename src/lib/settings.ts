import { unstable_cache } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import type { AppSettings } from "@/types/database";

const DEFAULT_SETTINGS: AppSettings = {
  id: "active",
  academic_year: "2025/2026",
  semester_type: "Ganjil",
  updated_at: new Date().toISOString(),
  updated_by: null,
};

/**
 * Mengambil pengaturan Tahun Ajaran & Semester Aktif dengan cache 5 menit
 * agar tidak memanggil query Supabase berulang di setiap perpindahan halaman.
 */
export const getCachedAcademicSettings = unstable_cache(
  async (): Promise<AppSettings> => {
    try {
      const admin = createAdminClient();
      const { data } = await admin
        .from("app_settings")
        .select("*")
        .eq("id", "active")
        .maybeSingle();
      if (data) return data as AppSettings;
    } catch {
      // Fallback jika tabel belum tersedia
    }
    return DEFAULT_SETTINGS;
  },
  ["app_settings_active"],
  { revalidate: 300, tags: ["app_settings"] }
);
