"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import type { Assessment, AssignmentSubmission, Profile } from "@/types/database";
import {
  ArrowLeft,
  Upload,
  CheckCircle2,
  Clock,
  Download,
  Loader2,
  Lock,
} from "lucide-react";

interface Props {
  courseId: string;
  profile: Profile;
  assessment: Assessment;
  existingSubmission: AssignmentSubmission | null;
}

export default function AssignmentSubmitClient({
  courseId,
  profile,
  assessment,
  existingSubmission,
}: Props) {
  const router = useRouter();
  const [submission, setSubmission] = useState<AssignmentSubmission | null>(
    existingSubmission
  );
  const [file, setFile] = useState<File | null>(null);
  const [notes, setNotes] = useState(existingSubmission?.notes || "");
  const [loading, setLoading] = useState(false);

  const isPastDue = new Date(assessment.due_date) < new Date();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!file) {
      alert("Pilih file tugas yang akan diupload.");
      return;
    }
    setLoading(true);
    const supabase = createClient();

    const safePath = `${assessment.id}/${profile.id}/${Date.now()}_${file.name.replace(
      /[^a-zA-Z0-9._-]/g,
      "_"
    )}`;

    const { error: uploadErr } = await supabase.storage
      .from("submissions")
      .upload(safePath, file);

    if (uploadErr) {
      alert("Gagal mengupload file: " + uploadErr.message);
      setLoading(false);
      return;
    }

    const { data: pub } = supabase.storage.from("submissions").getPublicUrl(safePath);

    const { data, error } = await supabase
      .from("assignment_submissions")
      .upsert(
        {
          assessment_id: assessment.id,
          student_id: profile.id,
          file_url: pub.publicUrl,
          file_name: file.name,
          notes: notes.trim() || null,
          submitted_at: new Date().toISOString(),
        },
        { onConflict: "assessment_id,student_id" }
      )
      .select()
      .single();

    setLoading(false);
    if (error) {
      alert("Gagal menyimpan pengumpulan tugas: " + error.message);
      return;
    }

    setSubmission(data as AssignmentSubmission);
    setFile(null);
    router.refresh();
  }

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <Link
        href={`/courses/${courseId}`}
        className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-indigo-600"
      >
        <ArrowLeft className="w-4 h-4" /> Kembali ke Matakuliah
      </Link>

      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
        <div>
          <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-xs font-semibold">
            Penugasan Upload
          </span>
          <h1 className="text-2xl font-bold text-slate-900 mt-2">{assessment.title}</h1>
          {assessment.description && (
            <p className="text-sm text-slate-600 mt-1 whitespace-pre-wrap">
              {assessment.description}
            </p>
          )}
          <p
            className={`text-xs font-medium mt-3 inline-flex items-center gap-1.5 ${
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
        </div>

        {submission && (
          <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2">
            <p className="text-sm font-bold text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4" /> Penugasan Sudah Dikumpulkan
            </p>
            <p className="text-xs text-emerald-700">
              Dikumpulkan pada{" "}
              {new Date(submission.submitted_at).toLocaleString("id-ID")}
            </p>
            <a
              href={submission.file_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-emerald-300 text-emerald-800 text-xs font-semibold"
            >
              <Download className="w-3.5 h-3.5" /> {submission.file_name}
            </a>
            {submission.grade !== null && (
              <div className="pt-2 border-t border-emerald-200 text-xs text-emerald-900">
                <p className="font-bold">Nilai: {submission.grade} / 100</p>
                {submission.feedback && <p className="mt-0.5">Feedback: {submission.feedback}</p>}
              </div>
            )}
          </div>
        )}

        {isPastDue ? (
          <div className="p-4 rounded-xl bg-slate-100 text-slate-600 text-sm flex items-center gap-2">
            <Lock className="w-4 h-4" />
            Batas waktu pengumpulan tugas telah berakhir.
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 pt-2 border-t border-slate-100">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                {submission ? "Upload Ulang File Tugas (Mengganti file lama)" : "Pilih File Tugas"}
              </label>
              <input
                type="file"
                required
                onChange={(e) => setFile(e.target.files?.[0] || null)}
                className="block w-full text-sm text-slate-600 file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100"
              />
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
              {submission ? "Perbarui Pengumpulan Tugas" : "Kumpulkan Penugasan"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
