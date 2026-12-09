"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { extractAngkatanFromNim } from "@/lib/academic";
import type { Profile, UserRole } from "@/types/database";
import {
  UserPlus,
  Trash2,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Search,
  Pencil,
  Save,
  X,
  Power,
} from "lucide-react";

const COMMON_PRODI = [
  "Sistem Informasi",
  "Teknik Informatika",
  "Ilmu Komputer",
  "Teknologi Informasi",
  "Rekayasa Perangkat Lunak",
];

export default function AdminUsersClient({ initialUsers }: { initialUsers: Profile[] }) {
  const router = useRouter();
  const [users, setUsers] = useState<Profile[]>(initialUsers);
  const [roleFilter, setRoleFilter] = useState<string>("all");
  const [prodiFilter, setProdiFilter] = useState<string>("all");
  const [angkatanFilter, setAngkatanFilter] = useState<string>("all");
  const [search, setSearch] = useState("");

  // Form Buat User Baru
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [nim, setNim] = useState("");
  const [prodi, setProdi] = useState("Sistem Informasi");
  const [kelas, setKelas] = useState("Kelas A");
  const [role, setRole] = useState<UserRole>("dosen");
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(
    null
  );

  // State Edit User (Super Admin mengelola semua akun: password, aktif/nonaktif, prodi, kelas, dll.)
  const [editingUser, setEditingUser] = useState<Profile | null>(null);
  const [editName, setEditName] = useState("");
  const [editNim, setEditNim] = useState("");
  const [editProdi, setEditProdi] = useState("");
  const [editKelas, setEditKelas] = useState("");
  const [editRole, setEditRole] = useState<UserRole>("mahasiswa");
  const [editActive, setEditActive] = useState(true);
  const [editPassword, setEditPassword] = useState("");
  const [editSaving, setEditSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const uniqueProdiList = Array.from(
    new Set(users.map((u) => u.prodi).filter((p): p is string => !!p && p.trim().length > 0))
  ).sort();

  const uniqueAngkatanList = Array.from(
    new Set(
      users
        .map((u) =>
          u.role === "mahasiswa" ? u.angkatan || extractAngkatanFromNim(u.nim) : null
        )
        .filter((a): a is string => !!a)
    )
  ).sort((a, b) => b.localeCompare(a));

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setFeedback(null);

    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: fullName,
          email,
          password,
          nim: role === "mahasiswa" ? nim : undefined,
          prodi: role !== "super_admin" ? prodi : undefined,
          kelas: role === "mahasiswa" ? kelas : undefined,
          role,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Gagal membuat pengguna." });
      } else {
        setFeedback({ type: "success", text: "Pengguna baru berhasil dibuat!" });
        if (data.user) {
          setUsers((prev) => [
            {
              id: data.user.id,
              email: email.trim().toLowerCase(),
              full_name: fullName.trim(),
              nim: role === "mahasiswa" ? nim.trim() || null : null,
              prodi: role !== "super_admin" ? prodi.trim() || null : null,
              kelas: role === "mahasiswa" ? kelas.trim() || "Kelas A" : null,
              role,
              is_active: true,
              created_at: new Date().toISOString(),
            },
            ...prev,
          ]);
        }
        setFullName("");
        setEmail("");
        setPassword("");
        setNim("");
        router.refresh();
      }
    } catch {
      setFeedback({ type: "error", text: "Terjadi kesalahan jaringan." });
    } finally {
      setLoading(false);
    }
  }

  function openEditModal(u: Profile) {
    setEditingUser(u);
    setEditName(u.full_name);
    setEditNim(u.nim || "");
    setEditProdi(u.prodi || "");
    setEditKelas(u.kelas || "");
    setEditRole(u.role);
    setEditActive(u.is_active !== false);
    setEditPassword("");
  }

  async function handleSaveEditUser(e: React.FormEvent) {
    e.preventDefault();
    if (!editingUser) return;
    setEditSaving(true);

    try {
      const res = await fetch("/api/admin/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editingUser.id,
          full_name: editName,
          nim: editRole === "mahasiswa" ? editNim || null : null,
          prodi: editRole !== "super_admin" ? editProdi || null : null,
          kelas: editRole === "mahasiswa" ? editKelas || "Kelas A" : null,
          role: editRole,
          is_active: editActive,
          password: editPassword.trim() ? editPassword.trim() : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || "Gagal memperbarui pengguna.");
      } else {
        setUsers((prev) =>
          prev.map((item) =>
            item.id === editingUser.id ? (data.profile as Profile) : item
          )
        );
        setEditingUser(null);
        setFeedback({
          type: "success",
          text: `Akun "${editName}" berhasil diperbarui.`,
        });
        router.refresh();
      }
    } catch {
      alert("Terjadi kesalahan jaringan.");
    } finally {
      setEditSaving(false);
    }
  }

  async function handleQuickToggleActive(u: Profile) {
    const nextState = u.is_active === false ? true : false;
    if (
      !confirm(
        `${nextState ? "Aktifkan" : "Nonaktifkan"} akun "${u.full_name}" (${u.email})?`
      )
    )
      return;

    setTogglingId(u.id);
    try {
      const res = await fetch("/api/admin/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: u.id, is_active: nextState }),
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || "Gagal mengubah status akun.");
      } else {
        setUsers((prev) =>
          prev.map((item) => (item.id === u.id ? (data.profile as Profile) : item))
        );
        router.refresh();
      }
    } finally {
      setTogglingId(null);
    }
  }

  async function handleDelete(id: string, name: string) {
    if (!confirm(`Yakin ingin menghapus akun "${name}" secara permanen?`)) return;
    const res = await fetch(`/api/admin/users?id=${id}`, { method: "DELETE" });
    const data = await res.json();
    if (!res.ok) {
      alert(data.error || "Gagal menghapus pengguna.");
      return;
    }
    setUsers((prev) => prev.filter((u) => u.id !== id));
    router.refresh();
  }

  const filtered = users.filter((u) => {
    const matchRole = roleFilter === "all" || u.role === roleFilter;
    const matchProdi = prodiFilter === "all" || (u.prodi || "") === prodiFilter;
    const uAngk =
      u.role === "mahasiswa" ? u.angkatan || extractAngkatanFromNim(u.nim) || "" : "";
    const matchAngkatan = angkatanFilter === "all" || uAngk === angkatanFilter;
    const q = search.toLowerCase();
    const matchQuery =
      !q ||
      u.full_name.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      (u.nim && u.nim.toLowerCase().includes(q)) ||
      (u.prodi && u.prodi.toLowerCase().includes(q)) ||
      uAngk.includes(q);
    return matchRole && matchProdi && matchAngkatan && matchQuery;
  });

  const roleBadge: Record<UserRole, string> = {
    super_admin: "bg-purple-100 text-purple-800",
    dosen: "bg-indigo-100 text-indigo-800",
    mahasiswa: "bg-emerald-100 text-emerald-800",
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Kelola Pengguna</h1>
        <p className="text-sm text-slate-500">
          Super Admin dapat membuat akun, mengatur Prodi, mengubah password, dan mengaktifkan/menonaktifkan akun user.
        </p>
      </div>

      {/* Form Tambah User */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs">
        <h2 className="font-semibold text-slate-900 flex items-center gap-2 mb-4">
          <UserPlus className="w-5 h-5 text-indigo-600" />
          Buat Pengguna Baru
        </h2>

        {feedback && (
          <div
            className={`mb-4 p-3.5 rounded-xl text-sm flex items-center gap-2 ${
              feedback.type === "success"
                ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                : "bg-red-50 text-red-700 border border-red-200"
            }`}
          >
            {feedback.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            {feedback.text}
          </div>
        )}

        <form
          onSubmit={handleCreateUser}
          className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4"
        >
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Role</label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole)}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500"
            >
              <option value="dosen">Dosen</option>
              <option value="mahasiswa">Mahasiswa</option>
              <option value="super_admin">Super Admin</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Nama Lengkap
            </label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Contoh: Dr. Budi Santoso"
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="budi@kampus.ac.id"
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Password (min. 6 karakter)
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          {role !== "super_admin" && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Program Studi (Prodi)
              </label>
              <input
                type="text"
                list="prodi-suggestions"
                value={prodi}
                onChange={(e) => setProdi(e.target.value)}
                placeholder="Contoh: Sistem Informasi"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500"
              />
              <datalist id="prodi-suggestions">
                {COMMON_PRODI.map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
            </div>
          )}

          {role === "mahasiswa" && (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">NIM</label>
                <input
                  type="text"
                  value={nim}
                  onChange={(e) => setNim(e.target.value)}
                  placeholder="Contoh: 202401001"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Kelas</label>
                <input
                  type="text"
                  value={kelas}
                  onChange={(e) => setKelas(e.target.value)}
                  placeholder="Contoh: Kelas A"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </>
          )}

          <div className="flex items-end">
            <button
              type="submit"
              disabled={loading}
              className="w-full py-2 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-sm font-semibold transition flex items-center justify-center gap-2 cursor-pointer"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <UserPlus className="w-4 h-4" />
              )}
              Tambah Pengguna
            </button>
          </div>
        </form>
      </div>

      {/* Modal Edit Akun User */}
      {editingUser && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEditUser}
            className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-lg p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-bold text-slate-900">Kelola Akun Pengguna</h3>
                <p className="text-xs text-slate-500">{editingUser.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nama Lengkap
                </label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Role</label>
                <select
                  value={editRole}
                  onChange={(e) => setEditRole(e.target.value as UserRole)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                >
                  <option value="super_admin">Super Admin</option>
                  <option value="dosen">Dosen</option>
                  <option value="mahasiswa">Mahasiswa</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Status Akun
                </label>
                <select
                  value={editActive ? "active" : "inactive"}
                  onChange={(e) => setEditActive(e.target.value === "active")}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                >
                  <option value="active">Aktif</option>
                  <option value="inactive">Nonaktif (Tidak Bisa Login)</option>
                </select>
              </div>

              {editRole !== "super_admin" && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Program Studi (Prodi)
                  </label>
                  <input
                    type="text"
                    list="prodi-suggestions"
                    value={editProdi}
                    onChange={(e) => setEditProdi(e.target.value)}
                    placeholder="Sistem Informasi"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
              )}

              {editRole === "mahasiswa" && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">NIM</label>
                    <input
                      type="text"
                      value={editNim}
                      onChange={(e) => setEditNim(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Kelas</label>
                    <input
                      type="text"
                      value={editKelas}
                      onChange={(e) => setEditKelas(e.target.value)}
                      placeholder="Kelas A"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                </>
              )}

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Ubah Password Baru (kosongkan jika tidak ingin mengubah)
                </label>
                <input
                  type="password"
                  minLength={6}
                  value={editPassword}
                  onChange={(e) => setEditPassword(e.target.value)}
                  placeholder="Minimal 6 karakter..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={editSaving}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {editSaving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                Simpan Perubahan
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Tabel Daftar User */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col lg:flex-row gap-3 justify-between">
          <div className="flex flex-col sm:flex-row gap-2 flex-1">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama, email, NIM, atau prodi..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <select
              value={prodiFilter}
              onChange={(e) => setProdiFilter(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
            >
              <option value="all">Semua Prodi</option>
              {uniqueProdiList.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>

            <select
              value={angkatanFilter}
              onChange={(e) => setAngkatanFilter(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
            >
              <option value="all">Semua Angkatan</option>
              {uniqueAngkatanList.map((a) => (
                <option key={a} value={a}>
                  Angkatan {a}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {["all", "super_admin", "dosen", "mahasiswa"].map((r) => (
              <button
                key={r}
                onClick={() => setRoleFilter(r)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
                  roleFilter === r
                    ? "bg-indigo-600 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {r === "all"
                  ? "Semua"
                  : r === "super_admin"
                  ? "Super Admin"
                  : r === "dosen"
                  ? "Dosen"
                  : "Mahasiswa"}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">Nama &amp; Email</th>
                <th className="px-4 py-3">NIM</th>
                <th className="px-4 py-3">Prodi</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((u) => {
                const isActive = u.is_active !== false;
                return (
                  <tr
                    key={u.id}
                    className={`hover:bg-slate-50 ${!isActive ? "bg-slate-50/80 opacity-75" : ""}`}
                  >
                    <td className="px-4 py-3.5">
                      <p className="font-medium text-slate-900">{u.full_name}</p>
                      <p className="text-xs text-slate-500">{u.email}</p>
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs text-slate-600">
                      <p>{u.nim || "-"}</p>
                      {u.role === "mahasiswa" && (u.angkatan || extractAngkatanFromNim(u.nim)) && (
                        <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 font-sans text-[10px] font-semibold">
                          Angk. {u.angkatan || extractAngkatanFromNim(u.nim)}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-700">
                      <p>{u.prodi || "-"}</p>
                      {u.kelas && (
                        <p className="text-[11px] font-semibold text-indigo-600">{u.kelas}</p>
                      )}
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${roleBadge[u.role]}`}
                      >
                        {u.role.replace("_", " ")}
                      </span>
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                          isActive
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-red-50 text-red-700"
                        }`}
                      >
                        {isActive ? "Aktif" : "Nonaktif"}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          onClick={() => openEditModal(u)}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 transition cursor-pointer"
                          title="Edit akun & password"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleQuickToggleActive(u)}
                          disabled={togglingId === u.id}
                          className={`p-1.5 rounded-lg transition cursor-pointer ${
                            isActive
                              ? "text-amber-600 hover:bg-amber-50"
                              : "text-emerald-600 hover:bg-emerald-50"
                          }`}
                          title={isActive ? "Nonaktifkan akun" : "Aktifkan akun"}
                        >
                          <Power className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleDelete(u.id, u.full_name)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition cursor-pointer"
                          title="Hapus pengguna"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-slate-500">
                    Tidak ada pengguna yang cocok.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
