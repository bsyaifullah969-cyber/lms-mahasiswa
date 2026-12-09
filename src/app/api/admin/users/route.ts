import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { extractAngkatanFromNim } from "@/lib/academic";
import type { UserRole } from "@/types/database";

async function verifySuperAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Unauthorized", status: 401 as const, user: null };

  const { data: caller } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  if (!caller || caller.role !== "super_admin") {
    return {
      error: "Hanya Super Admin yang dapat mengelola pengguna.",
      status: 403 as const,
      user: null,
    };
  }
  return { error: null, status: 200 as const, user };
}

export async function POST(request: Request) {
  try {
    const auth = await verifySuperAdmin();
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const body = await request.json();
    const {
      email,
      password,
      full_name,
      nim,
      prodi,
      kelas,
      role,
    }: {
      email: string;
      password: string;
      full_name: string;
      nim?: string;
      prodi?: string;
      kelas?: string;
      role: UserRole;
    } = body;

    if (!email || !password || !full_name || !role) {
      return NextResponse.json(
        { error: "Email, password, nama lengkap, dan role wajib diisi." },
        { status: 400 }
      );
    }

    if (password.length < 6) {
      return NextResponse.json(
        { error: "Password minimal 6 karakter." },
        { status: 400 }
      );
    }

    const cleanEmail = email.trim().toLowerCase();
    const cleanProdi = prodi?.trim() || null;
    const cleanNim = role === "mahasiswa" ? nim?.trim() || null : null;
    const cleanKelas = role === "mahasiswa" ? kelas?.trim() || "Kelas A" : null;
    const cleanAngkatan = role === "mahasiswa" ? extractAngkatanFromNim(cleanNim) : null;

    const admin = createAdminClient();
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email: cleanEmail,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: full_name.trim(),
        nim: cleanNim,
        prodi: cleanProdi,
        kelas: cleanKelas,
        angkatan: cleanAngkatan,
        role,
      },
    });

    if (createError) {
      return NextResponse.json({ error: createError.message }, { status: 400 });
    }

    if (created.user) {
      await admin.from("profiles").upsert({
        id: created.user.id,
        email: cleanEmail,
        full_name: full_name.trim(),
        nim: cleanNim,
        prodi: cleanProdi,
        kelas: cleanKelas,
        angkatan: cleanAngkatan,
        role,
        is_active: true,
      });
    }

    return NextResponse.json({
      message: "Pengguna berhasil dibuat.",
      user: created.user,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Terjadi kesalahan server.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const auth = await verifySuperAdmin();
    if (auth.error || !auth.user) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const body = await request.json();
    const {
      id,
      full_name,
      nim,
      prodi,
      kelas,
      role,
      is_active,
      password,
    }: {
      id: string;
      full_name?: string;
      nim?: string | null;
      prodi?: string | null;
      kelas?: string | null;
      role?: UserRole;
      is_active?: boolean;
      password?: string;
    } = body;

    if (!id) {
      return NextResponse.json({ error: "ID pengguna wajib diisi." }, { status: 400 });
    }

    if (id === auth.user.id && is_active === false) {
      return NextResponse.json(
        { error: "Tidak dapat menonaktifkan akun Anda sendiri." },
        { status: 400 }
      );
    }

    if (password && password.length > 0 && password.length < 6) {
      return NextResponse.json(
        { error: "Password baru minimal 6 karakter." },
        { status: 400 }
      );
    }

    const admin = createAdminClient();

    // Update Supabase Auth (password & ban/unban untuk status aktif/nonaktif)
    const authUpdate: {
      password?: string;
      ban_duration?: string;
      user_metadata?: Record<string, unknown>;
    } = {};

    if (password && password.trim().length >= 6) {
      authUpdate.password = password.trim();
    }
    if (typeof is_active === "boolean") {
      authUpdate.ban_duration = is_active ? "none" : "876000h";
    }
    if (full_name || role || prodi !== undefined || nim !== undefined || kelas !== undefined) {
      authUpdate.user_metadata = {
        ...(full_name ? { full_name: full_name.trim() } : {}),
        ...(role ? { role } : {}),
        ...(prodi !== undefined ? { prodi: prodi?.trim() || null } : {}),
        ...(nim !== undefined ? { nim: nim?.trim() || null } : {}),
        ...(kelas !== undefined ? { kelas: kelas?.trim() || null } : {}),
      };
    }

    if (Object.keys(authUpdate).length > 0) {
      const { error: authErr } = await admin.auth.admin.updateUserById(id, authUpdate);
      if (authErr) {
        return NextResponse.json({ error: authErr.message }, { status: 400 });
      }
    }

    // Update public.profiles
    const profileUpdate: Record<string, unknown> = {};
    if (full_name !== undefined) profileUpdate.full_name = full_name.trim();
    if (nim !== undefined) {
      const cleanNim = nim?.trim() || null;
      profileUpdate.nim = cleanNim;
      profileUpdate.angkatan =
        (role ?? "mahasiswa") === "mahasiswa" ? extractAngkatanFromNim(cleanNim) : null;
    }
    if (prodi !== undefined) profileUpdate.prodi = prodi?.trim() || null;
    if (kelas !== undefined) profileUpdate.kelas = kelas?.trim() || null;
    if (role !== undefined) {
      profileUpdate.role = role;
      if (role !== "mahasiswa") profileUpdate.angkatan = null;
    }
    if (typeof is_active === "boolean") profileUpdate.is_active = is_active;

    const { data: updatedProfile, error: profErr } = await admin
      .from("profiles")
      .update(profileUpdate)
      .eq("id", id)
      .select("*")
      .single();

    if (profErr) {
      return NextResponse.json({ error: profErr.message }, { status: 400 });
    }

    return NextResponse.json({
      message: "Data akun berhasil diperbarui.",
      profile: updatedProfile,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Terjadi kesalahan server.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const auth = await verifySuperAdmin();
    if (auth.error || !auth.user) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const { searchParams } = new URL(request.url);
    const userId = searchParams.get("id");
    if (!userId) {
      return NextResponse.json({ error: "ID user wajib disertakan." }, { status: 400 });
    }
    if (userId === auth.user.id) {
      return NextResponse.json(
        { error: "Tidak dapat menghapus akun sendiri." },
        { status: 400 }
      );
    }

    const admin = createAdminClient();
    const { error } = await admin.auth.admin.deleteUser(userId);
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ message: "Pengguna berhasil dihapus." });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Terjadi kesalahan server.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
