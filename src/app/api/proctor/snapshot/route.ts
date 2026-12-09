import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ActivityLogEntry } from "@/types/database";

/**
 * Backend API LMS untuk mencatat pelanggaran pengawasan AI beserta
 * bukti foto kamera & screenshot halaman ujian (tanpa meminta izin screen-share ke mahasiswa).
 */
export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const {
      targetType,
      attemptId,
      assessmentId,
      event,
      detail,
      webcam_snapshot,
      screen_snapshot,
    }: {
      targetType: "quiz" | "lab";
      attemptId?: string;
      assessmentId?: string;
      event: ActivityLogEntry["event"];
      detail: string;
      webcam_snapshot?: string;
      screen_snapshot?: string;
    } = body;

    if (!event || !detail) {
      return NextResponse.json({ error: "Event dan detail wajib diisi." }, { status: 400 });
    }

    const admin = createAdminClient();
    const now = new Date().toISOString();

    if (targetType === "quiz" && attemptId) {
      const { data: attempt } = await admin
        .from("quiz_attempts")
        .select("id, student_id, tab_switch_count, activity_logs")
        .eq("id", attemptId)
        .eq("student_id", user.id)
        .maybeSingle();

      if (!attempt) {
        return NextResponse.json({ error: "Attempt tidak ditemukan." }, { status: 404 });
      }

      const existingLogs: ActivityLogEntry[] = Array.isArray(attempt.activity_logs)
        ? (attempt.activity_logs as ActivityLogEntry[])
        : [];
      const snapCount = existingLogs.filter(
        (l) => l.webcam_snapshot || l.screen_snapshot
      ).length;

      const newEntry: ActivityLogEntry = {
        event,
        timestamp: now,
        detail,
        ...(snapCount < 15 && webcam_snapshot ? { webcam_snapshot } : {}),
        ...(snapCount < 15 && screen_snapshot ? { screen_snapshot } : {}),
      };

      const nextLogs = [...existingLogs, newEntry];
      const nextCount = Number(attempt.tab_switch_count || 0) + 1;

      await admin
        .from("quiz_attempts")
        .update({
          tab_switch_count: nextCount,
          activity_logs: nextLogs,
        })
        .eq("id", attempt.id);

      return NextResponse.json({ ok: true, count: nextCount, entry: newEntry });
    }

    if (targetType === "lab" && assessmentId) {
      const { data: lab } = await admin
        .from("network_lab_submissions")
        .select("id, tab_switch_count, activity_logs")
        .eq("assessment_id", assessmentId)
        .eq("student_id", user.id)
        .maybeSingle();

      if (lab) {
        const existingLogs: ActivityLogEntry[] = Array.isArray(lab.activity_logs)
          ? (lab.activity_logs as ActivityLogEntry[])
          : [];
        const snapCount = existingLogs.filter(
          (l) => l.webcam_snapshot || l.screen_snapshot
        ).length;

        const newEntry: ActivityLogEntry = {
          event,
          timestamp: now,
          detail,
          ...(snapCount < 15 && webcam_snapshot ? { webcam_snapshot } : {}),
          ...(snapCount < 15 && screen_snapshot ? { screen_snapshot } : {}),
        };

        const nextLogs = [...existingLogs, newEntry];
        const nextCount = Number(lab.tab_switch_count || 0) + 1;

        await admin
          .from("network_lab_submissions")
          .update({
            tab_switch_count: nextCount,
            activity_logs: nextLogs,
          })
          .eq("id", lab.id);

        return NextResponse.json({ ok: true, count: nextCount, entry: newEntry });
      }
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
