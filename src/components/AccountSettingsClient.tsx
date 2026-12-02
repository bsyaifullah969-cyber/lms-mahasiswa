"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Profile } from "@/types/database";
import { KeyRound, User, CheckCircle2, AlertCircle, Loader2 } from "lucide-react";

export default function AccountSettingsClient({ profile }: { profile: Profile }) {
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(
    null
  );

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);

    if (newPassword.length < 6) {
      setFeedback({ type: "error", text: "Password baru minimal 6 karakter." });
      return;
    }

    if (newPassword !== confirmPassword) {
      setFeedback({ type: "error", text: "Konfirmasi password tidak cocok." });
      return;
    }

    setLoading(true);
    const supabase = createClient();
    const { error } = await supabase.auth.updateUser({
      password: newPassword,
    });
    setLoading(false);

    if (error) {
      setFeedback({ type: "error", text: error.message });
      return;
    }

    setNewPassword("");
    setConfirmPassword("");
    setFeedback({ type: "success", text: "Password akun Anda berhasil diperbarui!" });
  }

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Pengaturan Akun</h1>
        <p className="text-sm text-slate-500">
          Lihat informasi profil dan ubah password akun Anda.
        </p>
      </div>

      {/* Info Profil */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
        <h2 className="font-semibold text-slate-900 flex items-center gap-2">
          <User className="w-5 h-5 text-indigo-600" />
          Informasi Akun
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
          <div>
            <p className="text-xs text-slate-500">Nama Lengkap</p>
            <p className="font-semibold text-slate-900">{profile.full_name}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Email</p>
            <p className="font-medium text-slate-800">{profile.email}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Role</p>
            <p className="font-semibold text-indigo-700 capitalize">
              {profile.role.replace("_", " ")}
            </p>
          </div>
          {profile.nim && (
            <div>
              <p className="text-xs text-slate-500">NIM</p>
              <p className="font-mono font-semibold text-slate-900">{profile.nim}</p>
            </div>
          )}
          {profile.prodi && (
            <div>
              <p className="text-xs text-slate-500">Program Studi (Prodi)</p>
              <p className="font-semibold text-slate-900">{profile.prodi}</p>
            </div>
          )}
          {profile.kelas && (
            <div>
              <p className="text-xs text-slate-500">Kelas</p>
              <p className="font-semibold text-indigo-700">{profile.kelas}</p>
            </div>
          )}
        </div>
      </div>

      {/* Form Ubah Password */}
      <form
        onSubmit={handleChangePassword}
        className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4"
      >
        <h2 className="font-semibold text-slate-900 flex items-center gap-2">
          <KeyRound className="w-5 h-5 text-indigo-600" />
          Ubah Password
        </h2>

        {feedback && (
          <div
            className={`p-3.5 rounded-xl text-sm flex items-center gap-2 ${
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

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Password Baru (minimal 6 karakter)
          </label>
          <input
            type="password"
            required
            minLength={6}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Masukkan password baru"
            className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Konfirmasi Password Baru
          </label>
          <input
            type="password"
            required
            minLength={6}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Ulangi password baru"
            className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={loading}
            className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <KeyRound className="w-4 h-4" />
            )}
            Simpan Password Baru
          </button>
        </div>
      </form>
    </div>
  );
}
