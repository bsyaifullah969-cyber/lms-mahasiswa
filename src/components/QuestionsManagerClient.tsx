"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import type { Assessment, Question, QuestionType } from "@/types/database";
import {
  ArrowLeft,
  Plus,
  Trash2,
  Play,
  History,
  CheckCircle2,
  Loader2,
  ListChecks,
  AlignLeft,
} from "lucide-react";

interface Props {
  courseId: string;
  courseName: string;
  assessment: Assessment;
  initialQuestions: Question[];
}

export default function QuestionsManagerClient({
  courseId,
  courseName,
  assessment,
  initialQuestions,
}: Props) {
  const router = useRouter();
  const [questions, setQuestions] = useState<Question[]>(initialQuestions);
  const [type, setType] = useState<QuestionType>("multiple_choice");
  const [questionText, setQuestionText] = useState("");
  const [points, setPoints] = useState("10");
  const [optA, setOptA] = useState("");
  const [optB, setOptB] = useState("");
  const [optC, setOptC] = useState("");
  const [optD, setOptD] = useState("");
  const [correctOption, setCorrectOption] = useState("A");
  const [loading, setLoading] = useState(false);

  const totalPoints = questions.reduce((acc, q) => acc + q.points, 0);

  async function handleAddQuestion(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    const supabase = createClient();

    const options =
      type === "multiple_choice"
        ? [
            { key: "A", text: optA.trim() },
            { key: "B", text: optB.trim() },
            { key: "C", text: optC.trim() },
            { key: "D", text: optD.trim() },
          ].filter((o) => o.text.length > 0)
        : [];

    if (type === "multiple_choice" && options.length < 2) {
      alert("Minimal isi 2 pilihan jawaban untuk soal pilihan ganda.");
      setLoading(false);
      return;
    }

    const { data, error } = await supabase
      .from("questions")
      .insert({
        assessment_id: assessment.id,
        type,
        question_text: questionText.trim(),
        options,
        correct_option: type === "multiple_choice" ? correctOption : null,
        points: Number(points) || 10,
        order_index: questions.length + 1,
      })
      .select()
      .single();

    setLoading(false);
    if (error) {
      alert("Gagal menyimpan soal: " + error.message);
      return;
    }

    setQuestions((prev) => [...prev, data as Question]);
    setQuestionText("");
    setOptA("");
    setOptB("");
    setOptC("");
    setOptD("");
    setCorrectOption("A");
    router.refresh();
  }

  async function handleDelete(id: string) {
    if (!confirm("Hapus soal ini?")) return;
    const supabase = createClient();
    const { error } = await supabase.from("questions").delete().eq("id", id);
    if (error) {
      alert(error.message);
      return;
    }
    setQuestions((prev) => prev.filter((q) => q.id !== id));
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <Link
            href={`/courses/${courseId}`}
            className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-indigo-600 mb-2"
          >
            <ArrowLeft className="w-4 h-4" /> Kembali ke {courseName}
          </Link>
          <h1 className="text-2xl font-bold text-slate-900">
            Kelola Soal: {assessment.title}
          </h1>
          <p className="text-sm text-slate-500">
            Total {questions.length} soal · Skor maksimal {totalPoints} poin
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            href={`/courses/${courseId}/assessments/${assessment.id}/take?preview=true`}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-sm font-semibold shadow-xs"
          >
            <Play className="w-4 h-4" />
            Testing Soal (Mode Mahasiswa)
          </Link>
          <Link
            href={`/courses/${courseId}/assessments/${assessment.id}/results`}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-sm font-semibold"
          >
            <History className="w-4 h-4" />
            Histori &amp; Nilai
          </Link>
        </div>
      </div>

      {/* Form Tambah Soal */}
      <form
        onSubmit={handleAddQuestion}
        className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4"
      >
        <h2 className="font-semibold text-slate-900 flex items-center gap-2">
          <Plus className="w-5 h-5 text-indigo-600" />
          Tambah Soal Baru (Pilihan Ganda / Essay)
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Tipe Soal
            </label>
            <select
              value={type}
              onChange={(e) => setType(e.target.value as QuestionType)}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
            >
              <option value="multiple_choice">Pilihan Ganda (Nilai Otomatis)</option>
              <option value="essay">Essay (Penilaian Manual Dosen)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Bobot Poin
            </label>
            <input
              type="number"
              required
              min={1}
              max={100}
              value={points}
              onChange={(e) => setPoints(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Pertanyaan
          </label>
          <textarea
            required
            rows={3}
            value={questionText}
            onChange={(e) => setQuestionText(e.target.value)}
            placeholder="Tuliskan soal di sini..."
            className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
          />
        </div>

        {type === "multiple_choice" && (
          <div className="space-y-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
            <p className="text-xs font-semibold text-slate-700">
              Opsi Pilihan Ganda &amp; Kunci Jawaban
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {[
                { key: "A", val: optA, set: setOptA, req: true },
                { key: "B", val: optB, set: setOptB, req: true },
                { key: "C", val: optC, set: setOptC, req: false },
                { key: "D", val: optD, set: setOptD, req: false },
              ].map((o) => (
                <div key={o.key} className="flex items-center gap-2">
                  <span className="w-7 h-7 rounded-lg bg-white border border-slate-300 flex items-center justify-center text-xs font-bold text-slate-700 shrink-0">
                    {o.key}
                  </span>
                  <input
                    type="text"
                    required={o.req}
                    value={o.val}
                    onChange={(e) => o.set(e.target.value)}
                    placeholder={`Pilihan ${o.key}${o.req ? " (wajib)" : ""}`}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-sm bg-white"
                  />
                </div>
              ))}
            </div>

            <div className="pt-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Kunci Jawaban Benar (untuk penilaian otomatis)
              </label>
              <select
                value={correctOption}
                onChange={(e) => setCorrectOption(e.target.value)}
                className="px-3.5 py-2 rounded-xl border border-slate-300 text-sm bg-white"
              >
                <option value="A">Pilihan A</option>
                <option value="B">Pilihan B</option>
                <option value="C">Pilihan C</option>
                <option value="D">Pilihan D</option>
              </select>
            </div>
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={loading}
            className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            Simpan Soal
          </button>
        </div>
      </form>

      {/* Daftar Soal */}
      <div className="space-y-3">
        {questions.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
            Belum ada soal. Tambahkan soal Pilihan Ganda atau Essay di atas.
          </div>
        ) : (
          questions.map((q, index) => (
            <div
              key={q.id}
              className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-xs font-bold">
                      Soal #{index + 1}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium ${
                        q.type === "multiple_choice"
                          ? "bg-indigo-50 text-indigo-700"
                          : "bg-purple-50 text-purple-700"
                      }`}
                    >
                      {q.type === "multiple_choice" ? (
                        <>
                          <ListChecks className="w-3 h-3" /> Pilihan Ganda
                        </>
                      ) : (
                        <>
                          <AlignLeft className="w-3 h-3" /> Essay
                        </>
                      )}
                    </span>
                    <span className="text-xs font-semibold text-emerald-700">
                      {q.points} poin
                    </span>
                  </div>
                  <p className="text-sm font-medium text-slate-900 whitespace-pre-wrap pt-1">
                    {q.question_text}
                  </p>
                </div>
                <button
                  onClick={() => handleDelete(q.id)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                  title="Hapus soal"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              {q.type === "multiple_choice" && Array.isArray(q.options) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  {q.options.map((opt) => {
                    const isCorrect = opt.key === q.correct_option;
                    return (
                      <div
                        key={opt.key}
                        className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs border ${
                          isCorrect
                            ? "bg-emerald-50 border-emerald-300 text-emerald-900 font-semibold"
                            : "bg-slate-50 border-slate-200 text-slate-700"
                        }`}
                      >
                        <span className="font-bold">{opt.key}.</span>
                        <span className="flex-1">{opt.text}</span>
                        {isCorrect && (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
