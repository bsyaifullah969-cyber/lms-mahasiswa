import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

interface StudentRow {
  nama: string;
  nim: string;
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
        { error: "Hanya Dosen atau Super Admin yang dapat mengimpor mahasiswa." },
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

    // Jika role dosen, pastikan dia pengampu matakuliah tersebut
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
      email: string;
      defaultPassword: string;
      status: "created_and_enrolled" | "enrolled_existing" | "failed";
      error?: string;
    }[] = [];

    for (const row of students) {
      const nama = String(row.nama || "").trim();
      const nim = String(row.nim || "").trim();

      if (!nama || !nim) {
        results.push({
          nim: nim || "-",
          nama: nama || "-",
          email: "-",
          defaultPassword: "-",
          status: "failed",
          error: "Nama atau NIM kosong",
        });
        continue;
      }

      const cleanNim = nim.replace(/\s+/g, "");
      const email = `${cleanNim.toLowerCase()}@mahasiswa.lms.ac.id`;
      const defaultPassword = `Mhs${cleanNim}`;

      // Cek apakah mahasiswa dengan NIM atau email tersebut sudah ada
      const { data: existingProfile } = await admin
        .from("profiles")
        .select("id, email")
        .or(`nim.eq.${cleanNim},email.eq.${email}`)
        .maybeSingle();

      let studentId = existingProfile?.id;
      let status: "created_and_enrolled" | "enrolled_existing" = "enrolled_existing";

      if (!studentId) {
        const { data: created, error: createErr } = await admin.auth.admin.createUser({
          email,
          password: defaultPassword,
          email_confirm: true,
          user_metadata: {
            full_name: nama,
            nim: cleanNim,
            role: "mahasiswa",
          },
        });

        if (createErr || !created.user) {
          results.push({
            nim: cleanNim,
            nama,
            email,
            defaultPassword,
            status: "failed",
            error: createErr?.message || "Gagal membuat akun",
          });
          continue;
        }

        studentId = created.user.id;
        status = "created_and_enrolled";

        await admin.from("profiles").upsert({
          id: studentId,
          email,
          full_name: nama,
          nim: cleanNim,
          role: "mahasiswa",
        });
      }

      // Enroll ke matakuliah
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
          nama,
          email,
          defaultPassword,
          status: "failed",
          error: enrollErr.message,
        });
      } else {
        results.push({
          nim: cleanNim,
          nama,
          email,
          defaultPassword,
          status,
        });
      }
    }

    const successCount = results.filter((r) => r.status !== "failed").length;
    return NextResponse.json({
      message: `${successCount} dari ${results.length} mahasiswa berhasil diproses.`,
      results,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Terjadi kesalahan server.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
