import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

interface ImportGroupRow {
  studentId: string;
  groupName: string;
}

export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Sesi login tidak valid." }, { status: 401 });
    }

    const admin = createAdminClient();
    const { data: profile } = await admin
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single();

    if (!profile || (profile.role !== "dosen" && profile.role !== "super_admin")) {
      return NextResponse.json(
        { error: "Hanya Dosen / Super Admin yang dapat mengimpor kelompok." },
        { status: 403 }
      );
    }

    const body = (await req.json()) as {
      assessmentId?: string;
      rows?: ImportGroupRow[];
    };

    const assessmentId = String(body.assessmentId || "").trim();
    const rows = Array.isArray(body.rows) ? body.rows : [];

    if (!assessmentId || rows.length === 0) {
      return NextResponse.json(
        { error: "assessmentId dan data baris kelompok wajib diisi." },
        { status: 400 }
      );
    }

    // Ambil kelompok yang sudah ada untuk assessment ini
    const { data: existingGroups } = await admin
      .from("assessment_groups")
      .select("id, name, leader_id, members:assessment_group_members(student_id)")
      .eq("assessment_id", assessmentId);

    const groupByNormName = new Map<string, { id: string; name: string; leader_id: string }>();
    const assignedStudentIds = new Set<string>();

    for (const g of existingGroups || []) {
      groupByNormName.set(g.name.trim().toLowerCase(), {
        id: g.id,
        name: g.name,
        leader_id: g.leader_id,
      });
      assignedStudentIds.add(g.leader_id);
      const mems = Array.isArray(g.members) ? g.members : [];
      for (const m of mems as { student_id: string }[]) {
        assignedStudentIds.add(m.student_id);
      }
    }

    // Kelompokkan baris Excel berdasarkan nama kelompok (pertahankan urutan baris)
    const groupedMap = new Map<string, { displayName: string; studentIds: string[] }>();
    for (const r of rows) {
      const sid = String(r.studentId || "").trim();
      const rawName = String(r.groupName || "").trim();
      if (!sid || !rawName) continue;
      if (assignedStudentIds.has(sid)) continue;

      const displayName = /^\d+$/.test(rawName) ? `Kelompok ${rawName}` : rawName;
      const key = displayName.toLowerCase();

      if (!groupedMap.has(key)) {
        groupedMap.set(key, { displayName, studentIds: [] });
      }
      groupedMap.get(key)!.studentIds.push(sid);
      assignedStudentIds.add(sid);
    }

    let createdGroupsCount = 0;
    let addedMembersCount = 0;

    for (const [normKey, entry] of groupedMap.entries()) {
      if (entry.studentIds.length === 0) continue;

      let targetGroupId: string;
      let memberIdsToInsert: string[];

      const existing = groupByNormName.get(normKey);
      if (existing) {
        // Kelompok sudah ada -> semua baris menjadi anggota tambahan
        targetGroupId = existing.id;
        memberIdsToInsert = entry.studentIds;
      } else {
        // Kelompok baru -> mahasiswa pertama jadi Ketua, sisanya jadi Anggota
        const [leaderId, ...restMembers] = entry.studentIds;
        const { data: newGroup, error: grpErr } = await admin
          .from("assessment_groups")
          .insert({
            assessment_id: assessmentId,
            name: entry.displayName,
            leader_id: leaderId,
          })
          .select("id, name, leader_id")
          .single();

        if (grpErr || !newGroup) {
          return NextResponse.json(
            { error: `Gagal membuat ${entry.displayName}: ${grpErr?.message || "Unknown"}` },
            { status: 500 }
          );
        }

        targetGroupId = newGroup.id;
        groupByNormName.set(normKey, newGroup);
        createdGroupsCount += 1;
        memberIdsToInsert = restMembers;
      }

      if (memberIdsToInsert.length > 0) {
        const memPayload = memberIdsToInsert.map((sid) => ({
          group_id: targetGroupId,
          student_id: sid,
        }));
        const { error: memErr } = await admin
          .from("assessment_group_members")
          .upsert(memPayload, { onConflict: "group_id,student_id" });

        if (memErr) {
          return NextResponse.json(
            { error: `Gagal menambahkan anggota ke ${entry.displayName}: ${memErr.message}` },
            { status: 500 }
          );
        }
        addedMembersCount += memberIdsToInsert.length;
      }
    }

    // Kembalikan seluruh daftar kelompok terbaru lengkap dengan leader & members
    const { data: refreshedGroups } = await admin
      .from("assessment_groups")
      .select(
        "*, leader:profiles!assessment_groups_leader_id_fkey(*), members:assessment_group_members(*, student:profiles!assessment_group_members_student_id_fkey(*))"
      )
      .eq("assessment_id", assessmentId)
      .order("created_at", { ascending: true });

    return NextResponse.json({
      ok: true,
      createdGroupsCount,
      addedMembersCount,
      groups: refreshedGroups || [],
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Gagal mengimpor kelompok dari Excel.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
