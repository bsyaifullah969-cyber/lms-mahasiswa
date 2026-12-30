"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import type {
  Assessment,
  AssessmentGroup,
  AssignmentSubmission,
  Profile,
} from "@/types/database";
import {
  ArrowLeft,
  Upload,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  Lock,
  Users,
  Crown,
  UserPlus,
  Trash2,
  HardDrive,
} from "lucide-react";

interface Props {
  courseId: string;
  courseName?: string;
  profile: Profile;
  assessment: Assessment;
  existingSubmission: AssignmentSubmission | null;
  initialGroups?: AssessmentGroup[];
  enrolledStudents?: Profile[];
}

export default function AssignmentSubmitClient({
  courseId,
  courseName,
  profile,
  assessment,
  existingSubmission,
  initialGroups = [],
  enrolledStudents = [],
}: Props) {
  const router = useRouter();
  const [submission, setSubmission] = useState<AssignmentSubmission | null>(
    existingSubmission
  );
  const [groups, setGroups] = useState<AssessmentGroup[]>(initialGroups);
  const [selectedStudentId, setSelectedStudentId] = useState<string>("");
  const [memberLoading, setMemberLoading] = useState(false);

  const [file, setFile] = useState<File | null>(null);
  const [notes, setNotes] = useState(existingSubmission?.notes || "");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isPastDue = new Date(assessment.due_date) < new Date();
  const isGroupMode = assessment.submission_mode === "group";
  const maxFileMb = Math.min(15, Math.max(0.5, Number(assessment.max_file_size_mb) || 15));

  const myGroup = isGroupMode
    ? groups.find(
        (g) =>
          g.leader_id === profile.id ||
          (g.members || []).some((m) => m.student_id === profile.id)
      ) || null
    : null;

  const isGroupLeader = isGroupMode && myGroup?.leader_id === profile.id;

  // Daftar mahasiswa yang sudah masuk kelompok manapun pada assessment ini
  const assignedStudentIds = new Set<string>();
  groups.forEach((g) => {
    assignedStudentIds.add(g.leader_id);
    (g.members || []).forEach((m) => assignedStudentIds.add(m.student_id));
  });

  const availableStudents = enrolledStudents.filter(
    (s) => !assignedStudentIds.has(s.id)
  );

  async function handleAddMember() {
    if (!myGroup || !isGroupLeader || !selectedStudentId) return;
    setMemberLoading(true);
    const supabase = createClient();
    const { data, error } = await supabase
      .from("assessment_group_members")
      .insert({
        group_id: myGroup.id,
        student_id: selectedStudentId,
      })
      .select("*, student:profiles!assessment_group_members_student_id_fkey(*)")
      .single();

    setMemberLoading(false);
    if (error) {
      alert("Gagal menambahkan anggota kelompok: " + error.message);
      return;
    }

    setGroups((prev) =>
      prev.map((g) =>
        g.id === myGroup.id
          ? { ...g, members: [...(g.members || []), data] }
          : g
      )
    );
    setSelectedStudentId("");
    router.refresh();
  }

  async function handleRemoveMember(memberId: string) {
    if (!myGroup || !isGroupLeader) return;
    if (!confirm("Keluarkan anggota ini dari kelompok?")) return;
    setMemberLoading(true);
    const supabase = createClient();
    const { error } = await supabase
      .from("assessment_group_members")
      .delete()
      .eq("id", memberId);

    setMemberLoading(false);
    if (error) {
      alert("Gagal menghapus anggota: " + error.message);
      return;
    }

    setGroups((prev) =>
      prev.map((g) =>
        g.id === myGroup.id
          ? { ...g, members: (g.members || []).filter((m) => m.id !== memberId) }
          : g
      )
    );
    router.refresh();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    if (!file) {
      setErrorMsg("Pilih file tugas yang akan diupload.");
      return;
    }
    const maxBytes = maxFileMb * 1024 * 1024;
    if (file.size > maxBytes) {
      const sizeMb = (file.size / (1024 * 1024)).toFixed(2);
      setErrorMsg(
        `Ukuran file terlalu besar (${sizeMb} MB). Maksimal ukuran file untuk tugas ini adalah ${maxFileMb} MB. Silakan kompres file PDF/dokumen Anda terlebih dahulu (misalnya di ilovepdf.com/compress_pdf), lalu upload ulang.`
      );
      return;
    }
    if (isGroupMode && !myGroup) {
      setErrorMsg("Anda belum tergabung dalam kelompok pada penugasan ini.");
      return;
    }
    if (isGroupMode && submission && submission.student_id !== profile.id) {
      setErrorMsg("Tugas kelompok Anda sudah dikumpulkan oleh anggota lain. Anda tidak perlu upload lagi.");
      return;
    }

    setLoading(true);
    try {
      const directThresholdBytes = 3.5 * 1024 * 1024;

      if (file.size > directThresholdBytes) {
        // File > 3.5 MB (hingga 15 MB): upload langsung dari browser ke Google Drive (melewati batas 4.5 MB Vercel)
        const prepRes = await fetch("/api/assignments/prepare-drive-upload", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            assessmentId: assessment.id,
            courseId,
            groupId: myGroup?.id || null,
            fileName: file.name,
            fileSize: file.size,
          }),
        });
        const prepData = await prepRes.json();
        if (!prepRes.ok || !prepData.uploadUrl) {
          setErrorMsg(prepData.error || "Gagal menyiapkan upload Google Drive.");
          setLoading(false);
          return;
        }

        const base64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const resStr = String(reader.result || "");
            const commaIdx = resStr.indexOf(",");
            resolve(commaIdx >= 0 ? resStr.slice(commaIdx + 1) : resStr);
          };
          reader.onerror = () => reject(new Error("Gagal membaca file dari perangkat."));
          reader.readAsDataURL(file);
        });

        const safeMimeType =
          !file.type || file.type.startsWith("application/vnd.google-apps.")
            ? "application/octet-stream"
            : file.type;

        const driveRes = await fetch(prepData.uploadUrl, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            secret: prepData.secret || "",
            rootFolderId: prepData.rootFolderId || "",
            folderName: prepData.folderName,
            fileName: prepData.driveFileName,
            mimeType: safeMimeType,
            base64,
          }),
        });

        const driveRaw = await driveRes.text();
        let driveJson: { ok?: boolean; error?: string; fileId?: string; webViewLink?: string } = {};
        try {
          driveJson = JSON.parse(driveRaw);
        } catch {
          setErrorMsg(`Respons Google Drive tidak valid (HTTP ${driveRes.status}).`);
          setLoading(false);
          return;
        }
        if (!driveJson.ok || !driveJson.fileId) {
          setErrorMsg(driveJson.error || "Gagal mengupload file besar ke Google Drive.");
          setLoading(false);
          return;
        }

        const recRes = await fetch("/api/assignments/record-drive-submission", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            assessmentId: assessment.id,
            groupId: prepData.resolvedGroupId || null,
            fileUrl:
              driveJson.webViewLink || `https://drive.google.com/file/d/${driveJson.fileId}/view`,
            fileName: file.name,
            driveFileId: driveJson.fileId,
            notes: notes.trim(),
          }),
        });
        const recData = await recRes.json();
        if (!recRes.ok) {
          setErrorMsg(recData.error || "File masuk Drive, namun gagal menyimpan catatan ke LMS.");
          setLoading(false);
          return;
        }
        if (recData.submission) {
          setSubmission(recData.submission);
        }
        setFile(null);
        router.refresh();
        return;
      }

      // File <= 3.5 MB: upload via API server (sekaligus ekstrak teks otomatis untuk Gemini AI)
      const fd = new FormData();
      fd.append("file", file);
      fd.append("assessmentId", assessment.id);
      fd.append("courseId", courseId);
      fd.append("notes", notes.trim());
      if (myGroup) {
        fd.append("groupId", myGroup.id);
      }

      const res = await fetch("/api/assignments/upload-drive", {
        method: "POST",
        body: fd,
      });
      const rawText = await res.text();
      let data: { error?: string; submission?: AssignmentSubmission } = {};
      try {
        data = JSON.parse(rawText);
      } catch {
        if (res.status === 413 || rawText.includes("Request Entity Too Large")) {
          setErrorMsg(
            `Ukuran file melebihi batas server (${maxFileMb} MB). Silakan kompres file terlebih dahulu lalu upload ulang.`
          );
        } else {
          setErrorMsg(`Gagal mengupload file (HTTP ${res.status}): ${rawText.slice(0, 140)}`);
        }
        setLoading(false);
        return;
      }
      if (!res.ok) {
        setErrorMsg(data.error || "Gagal mengupload file ke Google Drive.");
        setLoading(false);
        return;
      }

      if (data.submission) {
        setSubmission(data.submission);
      }
      setFile(null);
      router.refresh();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Terjadi kesalahan jaringan saat upload."
      );
    } finally {
      setLoading(false);
    }
  }

  const submittedByOtherMember =
    isGroupMode && !!submission && submission.student_id !== profile.id;
  const uploaderObj = submission?.student
    ? Array.isArray(submission.student)
      ? submission.student[0]
      : submission.student
    : null;
  const canSubmit =
    !isPastDue &&
    (!isGroupMode || (!!myGroup && !submittedByOtherMember));

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <Link
        href={`/courses/${courseId}`}
        className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-indigo-600"
      >
        <ArrowLeft className="w-4 h-4" /> Kembali ke Matakuliah
      </Link>

      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-xs font-semibold">
              Penugasan Upload (Google Drive)
            </span>
            <span
              className={`px-2.5 py-0.5 rounded-full text-xs font-semibold inline-flex items-center gap-1 ${
                isGroupMode
                  ? "bg-purple-50 text-purple-700"
                  : "bg-slate-100 text-slate-700"
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              {isGroupMode ? "Mode Kelompok" : "Mode Individu"}
            </span>
          </div>
          <h1 className="text-2xl font-bold text-slate-900 mt-2">{assessment.title}</h1>
          {assessment.description && (
            <p className="text-sm text-slate-600 mt-1 whitespace-pre-wrap">
              {assessment.description}
            </p>
          )}
          {assessment.grading_rubric && (
            <div className="mt-3 p-3.5 rounded-xl bg-amber-50/80 border border-amber-200 text-xs text-amber-950 space-y-1">
              <p className="font-bold text-amber-900">Rubrik Penilaian Dosen:</p>
              <p className="whitespace-pre-wrap leading-relaxed">{assessment.grading_rubric}</p>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-4 mt-3 text-xs">
            <p
              className={`font-medium inline-flex items-center gap-1.5 ${
                isPastDue ? "text-red-600" : "text-slate-500"
              }`}
            >
              <Clock className="w-4 h-4" />
              Batas Pengumpulan:{" "}
              {new Date(assessment.due_date).toLocaleString("id-ID", {
                day: "numeric",
                month: "long",
                year: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </p>
            <p className="text-indigo-700 font-medium inline-flex items-center gap-1.5">
              <HardDrive className="w-4 h-4" />
              Folder Drive: {courseName || "Matakuliah"}
            </p>
          </div>
        </div>

        {/* PANEL KELOMPOK (KHUSUS MODE KELOMPOK) */}
        {isGroupMode && (
          <div className="p-4 rounded-xl bg-purple-50/70 border border-purple-200 space-y-3">
            {!myGroup ? (
              <div className="text-xs text-purple-900 space-y-1">
                <p className="font-bold flex items-center gap-1.5 text-sm">
                  <Users className="w-4 h-4 text-purple-600" /> Anda Belum Tergabung dalam Kelompok
                </p>
                <p>
                  Penugasan ini bertipe <strong>Kelompok</strong>. Tunggu Dosen menunjuk Ketua
                  Kelompok, atau hubungi Ketua Kelompok Anda agar menambahkan nama Anda sebagai
                  anggota kelompok.
                </p>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-purple-950 flex items-center gap-1.5">
                      <Users className="w-4 h-4 text-purple-600" />
                      {myGroup.name}
                    </p>
                    <p className="text-xs text-purple-800 flex items-center gap-1 mt-0.5">
                      <Crown className="w-3.5 h-3.5 text-amber-600" />
                      Ketua Kelompok:{" "}
                      <strong>{myGroup.leader?.full_name || "Ketua"}</strong>{" "}
                      {isGroupLeader && (
                        <span className="ml-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                          Anda Ketua
                        </span>
                      )}
                    </p>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <p className="text-[11px] font-bold uppercase text-purple-800">
                    Anggota Kelompok ({(myGroup.members || []).length} orang)
                  </p>
                  {(myGroup.members || []).length === 0 ? (
                    <p className="text-xs text-purple-700 italic">
                      Belum ada anggota tambahan.
                    </p>
                  ) : (
                    <div className="space-y-1">
                      {(myGroup.members || []).map((m) => (
                        <div
                          key={m.id}
                          className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-white border border-purple-100 text-xs"
                        >
                          <span>
                            <strong>{m.student?.full_name || "Mahasiswa"}</strong>{" "}
                            {m.student?.nim && (
                              <span className="text-slate-500 font-mono">({m.student.nim})</span>
                            )}
                          </span>
                          {isGroupLeader && !isPastDue && (
                            <button
                              type="button"
                              disabled={memberLoading}
                              onClick={() => handleRemoveMember(m.id)}
                              className="text-red-500 hover:text-red-700 p-1 cursor-pointer"
                              title="Hapus anggota"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Ketua Kelompok dapat memilih anggotanya */}
                {isGroupLeader && !isPastDue && (
                  <div className="pt-2 border-t border-purple-200 flex flex-col sm:flex-row gap-2">
                    <select
                      value={selectedStudentId}
                      onChange={(e) => setSelectedStudentId(e.target.value)}
                      className="flex-1 px-3 py-2 rounded-xl border border-purple-300 bg-white text-xs"
                    >
                      <option value="">-- Pilih Mahasiswa untuk Ditambahkan ke Kelompok --</option>
                      {availableStudents.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.full_name} {s.nim ? `(${s.nim})` : ""}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!selectedStudentId || memberLoading}
                      onClick={handleAddMember}
                      className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      {memberLoading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <UserPlus className="w-3.5 h-3.5" />
                      )}
                      Tambah Anggota
                    </button>
                  </div>
                )}

                <div className="p-2.5 rounded-lg bg-white/80 border border-purple-200 text-xs text-purple-900">
                  ℹ️ Pada penugasan kelompok, <strong>semua anggota kelompok dapat mengupload tugas</strong>.
                  Jika salah satu anggota sudah mengupload, anggota lain tidak perlu mengupload lagi
                  dan nilai kelompok akan otomatis berlaku untuk seluruh anggota.
                </div>
              </>
            )}
          </div>
        )}

        {/* STATUS PENGUMPULAN */}
        {submission && (
          <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2">
            <p className="text-sm font-bold text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4" />{" "}
              {isGroupMode ? "Penugasan Kelompok Sudah Dikumpulkan" : "Penugasan Sudah Dikumpulkan"}
            </p>
            <p className="text-xs text-emerald-700">
              {isGroupMode && uploaderObj?.full_name ? (
                <>
                  Dikumpulkan oleh <strong>{uploaderObj.full_name}</strong> · Tersimpan di Google
                  Drive pada {new Date(submission.submitted_at).toLocaleString("id-ID")}
                </>
              ) : (
                <>
                  Tersimpan di Google Drive pada{" "}
                  {new Date(submission.submitted_at).toLocaleString("id-ID")}
                </>
              )}
            </p>
            {submittedByOtherMember && (
              <p className="text-xs font-semibold text-emerald-900 bg-emerald-100/80 px-3 py-1.5 rounded-lg">
                ✓ Tugas kelompok Anda sudah dikumpulkan oleh anggota lain — Anda tidak perlu
                mengupload lagi.
              </p>
            )}
            <a
              href={submission.file_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-emerald-300 text-emerald-800 text-xs font-semibold hover:bg-emerald-100"
            >
              <ExternalLink className="w-3.5 h-3.5" /> Buka di Google Drive: {submission.file_name}
            </a>
            {submission.grade !== null && (
              <div className="pt-2 border-t border-emerald-200 text-xs text-emerald-900">
                <p className="font-bold">Nilai: {submission.grade} / 100</p>
                {submission.feedback && <p className="mt-0.5">Feedback: {submission.feedback}</p>}
              </div>
            )}
          </div>
        )}

        {errorMsg && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 font-medium">
            {errorMsg}
          </div>
        )}

        {isPastDue ? (
          <div className="p-4 rounded-xl bg-slate-100 text-slate-600 text-sm flex items-center gap-2">
            <Lock className="w-4 h-4" />
            Batas waktu pengumpulan tugas telah berakhir.
          </div>
        ) : canSubmit ? (
          <form onSubmit={handleSubmit} className="space-y-4 pt-2 border-t border-slate-100">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                {submission
                  ? "Upload Ulang File Tugas ke Google Drive (Mengganti file lama)"
                  : "Pilih File Tugas (Otomatis masuk ke Google Drive Matakuliah)"}
              </label>
              <input
                type="file"
                required
                onChange={(e) => setFile(e.target.files?.[0] || null)}
                className="block w-full text-sm text-slate-600 file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100"
              />
              <p className="text-[11px] text-slate-400 mt-1">
                Maksimal ukuran file <strong>{maxFileMb} MB</strong> (format{" "}
                <strong>.pdf / .docx / .txt</strong>; jika file &gt; {maxFileMb} MB silakan kompres
                terlebih dahulu). File langsung tersimpan di Google Drive matakuliah ini dan
                otomatis dibaca sebagai acuan penilaian Gemini AI.
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Catatan untuk Dosen (Opsional)
              </label>
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Tambahkan keterangan jika diperlukan..."
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Upload className="w-4 h-4" />
              )}
              {loading
                ? "Mengupload ke Google Drive..."
                : submission
                ? "Perbarui File di Google Drive"
                : isGroupMode
                ? "Kumpulkan Tugas Kelompok ke Google Drive"
                : "Kumpulkan Penugasan ke Google Drive"}
            </button>
          </form>
        ) : null}
      </div>
    </div>
  );
}
