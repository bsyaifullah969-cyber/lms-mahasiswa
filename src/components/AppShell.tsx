"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { extractAngkatanFromNim, formatAcademicTerm } from "@/lib/academic";
import type { AppSettings, Profile } from "@/types/database";
import {
  GraduationCap,
  LayoutDashboard,
  BookOpen,
  Users,
  FolderKanban,
  LogOut,
  ShieldCheck,
  Menu,
  X,
  KeyRound,
  Award,
  PanelLeftClose,
  PanelLeftOpen,
  CalendarDays,
  Pencil,
  Save,
  Loader2,
  Camera,
} from "lucide-react";
import { useEffect, useState } from "react";

interface AppShellProps {
  profile: Profile;
  initialAcademicSettings: AppSettings;
  children: React.ReactNode;
}

export default function AppShell({
  profile,
  initialAcademicSettings,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const isLabPage =
    pathname.endsWith("/lab") ||
    pathname.endsWith("/diagram") ||
    pathname.endsWith("/take");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(isLabPage);

  // State Tahun Ajaran Aktif (Ganjil / Genap + Tahun)
  const [academicSettings, setAcademicSettings] = useState<AppSettings>(
    initialAcademicSettings
  );
  const [showTermModal, setShowTermModal] = useState(false);
  const [editSemType, setEditSemType] = useState<"Ganjil" | "Genap">(
    initialAcademicSettings.semester_type === "Genap" ? "Genap" : "Ganjil"
  );
  const [editYear, setEditYear] = useState(initialAcademicSettings.academic_year || "2025/2026");
  const [savingTerm, setSavingTerm] = useState(false);

  const studentAngkatan =
    profile.role === "mahasiswa"
      ? profile.angkatan || extractAngkatanFromNim(profile.nim)
      : null;

  async function handleSaveAcademicTerm(e: React.FormEvent) {
    e.preventDefault();
    setSavingTerm(true);
    const supabase = createClient();
    const { data, error } = await supabase
      .from("app_settings")
      .upsert(
        {
          id: "active",
          academic_year: editYear.trim() || "2025/2026",
          semester_type: editSemType,
          updated_at: new Date().toISOString(),
          updated_by: profile.id,
        },
        { onConflict: "id" }
      )
      .select("*")
      .single();
    setSavingTerm(false);
    if (error) {
      alert("Gagal menyimpan Tahun Ajaran Aktif (pastikan migration_v7.sql sudah dijalankan): " + error.message);
      return;
    }
    if (data) setAcademicSettings(data as AppSettings);
    setShowTermModal(false);
    router.refresh();
  }

  // Otomatis minimize sidebar saat masuk ke modul praktikum (/lab, /diagram) atau ujian (/take)
  useEffect(() => {
    if (
      pathname.endsWith("/lab") ||
      pathname.endsWith("/diagram") ||
      pathname.endsWith("/take")
    ) {
      setSidebarCollapsed(true);
    }
  }, [pathname]);

  const navItems = [
    {
      href: "/dashboard",
      label: "Dashboard",
      icon: LayoutDashboard,
      roles: ["super_admin", "dosen", "mahasiswa"],
    },
    {
      href: "/courses",
      label: "Matakuliah",
      icon: BookOpen,
      roles: ["super_admin", "dosen", "mahasiswa"],
    },
    {
      href: "/grades",
      label: "Rekap Nilai",
      icon: Award,
      roles: ["super_admin", "dosen", "mahasiswa"],
    },
    {
      href: "/admin/courses",
      label: "Kelola Matakuliah",
      icon: FolderKanban,
      roles: ["super_admin"],
    },
    {
      href: "/admin/users",
      label: "Kelola Pengguna",
      icon: Users,
      roles: ["super_admin"],
    },
    {
      href: "/face-profile",
      label: "Foto Profile",
      icon: Camera,
      roles: ["mahasiswa", "dosen", "super_admin"],
    },
    {
      href: "/settings",
      label: "Ubah Password",
      icon: KeyRound,
      roles: ["super_admin", "dosen", "mahasiswa"],
    },
  ].filter((item) => item.roles.includes(profile.role));

  async function handleLogout() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  const badgeColors = {
    super_admin: "bg-purple-100 text-purple-800 border-purple-200",
    dosen: "bg-indigo-100 text-indigo-800 border-indigo-200",
    mahasiswa: "bg-emerald-100 text-emerald-800 border-emerald-200",
  };

  const roleText = {
    super_admin: "Super Admin",
    dosen: "Dosen",
    mahasiswa: "Mahasiswa",
  };

  return (
    <div className="min-h-screen flex bg-slate-50">
      {/* Desktop Sidebar (bisa di-minimize) */}
      <aside
        className={`hidden md:flex md:flex-col bg-white border-r border-slate-200 shrink-0 transition-all duration-200 ${
          sidebarCollapsed ? "md:w-16" : "md:w-64"
        }`}
      >
        <div className="h-16 px-3 flex items-center justify-between border-b border-slate-200">
          {!sidebarCollapsed && (
            <div className="flex items-center gap-2.5 min-w-0 pl-1">
              <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
                <GraduationCap className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="font-bold text-slate-900 leading-tight truncate">
                  LMS Kampus
                </p>
                <p className="text-[11px] text-slate-500 truncate">Academic Portal</p>
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            className={`p-2 rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition cursor-pointer ${
              sidebarCollapsed ? "mx-auto" : ""
            }`}
            title={sidebarCollapsed ? "Perluas Sidebar" : "Minimize Sidebar"}
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="w-5 h-5" />
            ) : (
              <PanelLeftClose className="w-5 h-5" />
            )}
          </button>
        </div>

        {!sidebarCollapsed && (
          <div className="px-3 pt-3">
            <div className="rounded-xl bg-indigo-50/80 border border-indigo-200 px-3 py-2 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-indigo-600 flex items-center gap-1">
                  <CalendarDays className="w-3 h-3" /> Tahun Ajaran Aktif
                </p>
                <p className="text-xs font-bold text-indigo-950 truncate mt-0.5">
                  {formatAcademicTerm(
                    academicSettings.semester_type,
                    academicSettings.academic_year
                  )}
                </p>
              </div>
              {profile.role === "super_admin" && (
                <button
                  type="button"
                  onClick={() => {
                    setEditSemType(
                      academicSettings.semester_type === "Genap" ? "Genap" : "Ganjil"
                    );
                    setEditYear(academicSettings.academic_year || "2025/2026");
                    setShowTermModal(true);
                  }}
                  className="p-1.5 rounded-lg bg-white hover:bg-indigo-100 text-indigo-700 border border-indigo-200 cursor-pointer shrink-0"
                  title="Ubah Tahun Ajaran Aktif"
                >
                  <Pencil className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
        )}

        <nav className="flex-1 p-2 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active =
              pathname === item.href ||
              (item.href !== "/dashboard" && pathname.startsWith(item.href + "/"));
            return (
              <Link
                key={item.href}
                href={item.href}
                title={sidebarCollapsed ? item.label : undefined}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition ${
                  sidebarCollapsed ? "justify-center" : ""
                } ${
                  active
                    ? "bg-indigo-50 text-indigo-700"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
              </Link>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-200 space-y-3">
          {!sidebarCollapsed && (
            <div className="flex items-start gap-2.5">
              <div className="w-9 h-9 rounded-full bg-slate-200 overflow-hidden flex items-center justify-center text-sm font-bold text-slate-700 shrink-0">
                {profile.face_photo_url ? (
                  <img
                    src={profile.face_photo_url}
                    alt={profile.full_name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  profile.full_name.charAt(0).toUpperCase()
                )}
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 truncate">
                  {profile.full_name}
                </p>
                <p className="text-xs text-slate-500 truncate">{profile.email}</p>
                <div className="flex flex-wrap items-center gap-1 mt-1">
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-full border ${
                      badgeColors[profile.role]
                    }`}
                  >
                    {profile.role === "super_admin" && <ShieldCheck className="w-3 h-3" />}
                    {roleText[profile.role]}
                  </span>
                  {studentAngkatan && (
                    <span className="inline-flex items-center px-2 py-0.5 text-[11px] font-semibold rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                      Angk. {studentAngkatan}
                    </span>
                  )}
                </div>
              </div>
            </div>
          )}
          <button
            onClick={handleLogout}
            title={sidebarCollapsed ? "Keluar" : undefined}
            className="w-full flex items-center justify-center gap-2 px-2.5 py-2 rounded-xl text-sm font-medium text-red-600 hover:bg-red-50 border border-red-200 transition cursor-pointer"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {!sidebarCollapsed && <span>Keluar</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Header + Drawer */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="md:hidden h-14 px-4 bg-white border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center">
              <GraduationCap className="w-4 h-4" />
            </div>
            <span className="font-bold text-slate-900">LMS Kampus</span>
          </div>
          <button
            onClick={() => setMobileOpen(!mobileOpen)}
            className="p-2 rounded-lg text-slate-600 hover:bg-slate-100"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </header>

        {mobileOpen && (
          <div className="md:hidden bg-white border-b border-slate-200 px-4 py-3 space-y-2">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileOpen(false)}
                  className="flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-100"
                >
                  <Icon className="w-4 h-4" />
                  {item.label}
                </Link>
              );
            })}
            <button
              onClick={handleLogout}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium text-red-600 hover:bg-red-50"
            >
              <LogOut className="w-4 h-4" />
              Keluar ({profile.full_name})
            </button>
          </div>
        )}

        <main
          className={`flex-1 w-full mx-auto ${
            isLabPage ? "p-2 sm:p-3 max-w-none" : "p-4 sm:p-6 lg:p-8 max-w-7xl"
          }`}
        >
          {children}
        </main>
      </div>

      {/* Modal Ubah Tahun Ajaran Aktif (Super Admin) */}
      {showTermModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveAcademicTerm}
            className="bg-white rounded-2xl border border-slate-200 max-w-sm w-full p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-bold text-slate-900">Tahun Ajaran Aktif</h3>
                <p className="text-xs text-slate-500">
                  Atur semester Ganjil/Genap dan tahun ajaran aktif kampus.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowTermModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Semester
                </label>
                <select
                  value={editSemType}
                  onChange={(e) => setEditSemType(e.target.value as "Ganjil" | "Genap")}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  <option value="Ganjil">Ganjil</option>
                  <option value="Genap">Genap</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Tahun Ajaran
                </label>
                <input
                  type="text"
                  required
                  value={editYear}
                  onChange={(e) => setEditYear(e.target.value)}
                  placeholder="2025/2026"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowTermModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingTerm}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {savingTerm ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                Simpan
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
