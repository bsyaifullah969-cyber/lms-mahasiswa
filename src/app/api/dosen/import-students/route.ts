import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

interface StudentRow {
  nama: string;
  nim: string;
  prodi?: string;
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { data: caller } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single();

    if (!caller || !["super_admin", "dosen"].includes(caller.role)) {
      return NextResponse.json(
        { error: "Hanya Dosen atau Super Admin yang dapat menambahkan mahasiswa." },
        { status: 403 }
      );
    }

    const body = await request.json();
    const { courseId, students }: { courseId: string; students: StudentRow[] } = body;

    if (!courseId || !Array.isArray(students) || students.length === 0) {
      return NextResponse.json(
        { error: "Course ID dan daftar mahasiswa (nama, nim) wajib diisi." },
        { status: 400 }
      );
    }

    if (caller.role === "dosen") {
      const { data: course } = await supabase
        .from("courses")
        .select("id")
        .eq("id", courseId)
        .eq("dosen_id", user.id)
        .single();

      if (!course) {
        return NextResponse.json(
          { error: "Anda tidak memiliki akses ke matakuliah ini." },
          { status: 403 }
        );
      }
    }

    const admin = createAdminClient();
    const results: {
      nim: string;
      nama: string;
      prodi: string;
      email: string;
      defaultPassword: string;
      status: "created_and_enrolled" | "enrolled_existing" | "failed";
      error?: string;
    }[] = [];

    for (const row of students) {
      const nama = String(row.nama || "").trim();
      const nim = String(row.nim || "").trim();
      const prodi = String(row.prodi || "").trim() || "Sistem Informasi";

      if (!nama || !nim) {
        results.push({
          nim: nim || "-",
          nama: nama || "-",
          prodi,
          email: "-",
          defaultPassword: "-",
          status: "failed",
          error: "Nama atau NIM kosong",
        });
        continue;
      }

      const cleanNim = nim.replace(/\s+/g, "");
      const generatedEmail = `${cleanNim.toLowerCase()}@mahasiswa.lms.ac.id`;
      const defaultPassword = `Mhs${cleanNim}`;

      // Cek apakah mahasiswa SUDAH ADA di database (berdasarkan NIM atau email, case-insensitive)
      // Jika sudah ada -> langsung pakai data database yang ada & enroll ke matkul (TIDAK buat data baru)
      const { data: existingProfile } = await admin
        .from("profiles")
        .select("id, email, full_name, nim, prodi")
        .or(`nim.ilike.${cleanNim},email.ilike.${generatedEmail}`)
        .maybeSingle();

      let studentId = existingProfile?.id;
      let usedEmail = existingProfile?.email || generatedEmail;
      let usedNama = existingProfile?.full_name || nama;
      let usedProdi = existingProfile?.prodi || prodi;
      let status: "created_and_enrolled" | "enrolled_existing" = "enrolled_existing";

      if (!studentId) {
        const { data: created, error: createErr } = await admin.auth.admin.createUser({
          email: generatedEmail,
          password: defaultPassword,
          email_confirm: true,
          user_metadata: {
            full_name: nama,
            nim: cleanNim,
            prodi,
            role: "mahasiswa",
          },
        });

        if (createErr || !created.user) {
          results.push({
            nim: cleanNim,
            nama,
            prodi,
            email: generatedEmail,
            defaultPassword,
            status: "failed",
            error: createErr?.message || "Gagal membuat akun",
          });
          continue;
        }

        studentId = created.user.id;
        usedEmail = generatedEmail;
        usedNama = nama;
        usedProdi = prodi;
        status = "created_and_enrolled";

        await admin.from("profiles").upsert({
          id: studentId,
          email: generatedEmail,
          full_name: nama,
          nim: cleanNim,
          prodi,
          role: "mahasiswa",
          is_active: true,
        });
      }

      // Enroll mahasiswa (lama maupun baru) ke matakuliah
      const { error: enrollErr } = await admin.from("enrollments").upsert(
        {
          course_id: courseId,
          student_id: studentId,
        },
        { onConflict: "course_id,student_id" }
      );

      if (enrollErr) {
        results.push({
          nim: cleanNim,
          nama: usedNama,
          prodi: usedProdi,
          email: usedEmail,
          defaultPassword,
          status: "failed",
          error: enrollErr.message,
        });
      } else {
        results.push({
          nim: cleanNim,
          nama: usedNama,
          prodi: usedProdi,
          email: usedEmail,
          defaultPassword,
          status,
        });
      }
    }

    const existingCount = results.filter((r) => r.status === "enrolled_existing").length;
    const createdCount = results.filter((r) => r.status === "created_and_enrolled").length;
    const successCount = existingCount + createdCount;

    return NextResponse.json({
      message: `${successCount} dari ${results.length} mahasiswa berhasil didaftarkan (${createdCount} akun baru, ${existingCount} menggunakan data database yang sudah ada).`,
      results,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Terjadi kesalahan server.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
