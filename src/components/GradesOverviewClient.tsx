"use client";

import { useState } from "react";
import type * as XLSXType from "xlsx";
import { extractAngkatanFromNim } from "@/lib/academic";
import type {
  Assessment,
  AssignmentSubmission,
  Course,
  Enrollment,
  NetworkLabSubmission,
  Profile,
  QuizAttempt,
} from "@/types/database";
import { Award, Download, Search, FileSpreadsheet } from "lucide-react";

interface Props {
  profile: Profile;
  courses: Pick<Course, "id" | "code" | "name" | "kelas" | "semester">[];
  assessments: Assessment[];
  students: Profile[];
  enrollments: Pick<Enrollment, "course_id" | "student_id">[];
  attempts: QuizAttempt[];
  submissions: AssignmentSubmission[];
  labSubmissions: NetworkLabSubmission[];
}

export default function GradesOverviewClient({
  profile,
  courses,
  assessments,
  students,
  enrollments,
  attempts,
  submissions,
  labSubmissions,
}: Props) {
  const isStudent = profile.role === "mahasiswa";
  const [selectedCourseId, setSelectedCourseId] = useState<string>("all");
  const [prodiFilter, setProdiFilter] = useState<string>("all");
  const [kelasFilter, setKelasFilter] = useState<string>("all");
  const [angkatanFilter, setAngkatanFilter] = useState<string>("all");
  const [search, setSearch] = useState<string>("");

  const visibleCourses =
    selectedCourseId === "all"
      ? courses
      : courses.filter((c) => c.id === selectedCourseId);

  // Setiap matakuliah memiliki daftar ujian/asesmen di bawahnya
  const courseGroups = visibleCourses.map((c) => {
    const courseAssessments = assessments.filter((a) => a.course_id === c.id);
    return {
      course: c,
      assessments: courseAssessments,
      colSpan: Math.max(1, courseAssessments.length),
    };
  });

  const uniqueProdi = Array.from(
    new Set(
      students
        .map((s) => s.prodi)
        .filter((p): p is string => !!p && p.trim().length > 0)
    )
  ).sort();

  const uniqueKelas = Array.from(
    new Set(
      students
        .map((s) => s.kelas)
        .filter((k): k is string => !!k && k.trim().length > 0)
    )
  ).sort();

  const uniqueAngkatan = Array.from(
    new Set(
      students
        .map((s) => s.angkatan || extractAngkatanFromNim(s.nim))
        .filter((a): a is string => !!a)
    )
  ).sort((a, b) => b.localeCompare(a));

  const enrolledSet = new Set(enrollments.map((e) => `${e.course_id}_${e.student_id}`));

  const filteredStudents = students.filter((s) => {
    if (!isStudent) {
      // Jika memilih 1 matkul spesifik, tampilkan hanya mahasiswa yang terdaftar di matkul itu
      if (selectedCourseId !== "all" && !enrolledSet.has(`${selectedCourseId}_${s.id}`)) {
        return false;
      }
      if (prodiFilter !== "all" && (s.prodi || "") !== prodiFilter) return false;
      if (kelasFilter !== "all" && (s.kelas || "") !== kelasFilter) return false;
      const sAngk = s.angkatan || extractAngkatanFromNim(s.nim) || "";
      if (angkatanFilter !== "all" && sAngk !== angkatanFilter) return false;
      const q = search.trim().toLowerCase();
      if (
        q &&
        !s.full_name.toLowerCase().includes(q) &&
        !(s.nim && s.nim.toLowerCase().includes(q)) &&
        !(s.prodi && s.prodi.toLowerCase().includes(q))
      ) {
        return false;
      }
    }
    return true;
  });

  function getScore(studentId: string, courseId: string, assessment: Assessment): string | number {
    if (!enrolledSet.has(`${courseId}_${studentId}`)) {
      return "-";
    }
    if (assessment.type === "quiz") {
      // attempts sudah terurut submitted_at DESC -> ambil yang terbaru
      const at = attempts.find(
        (a) => a.assessment_id === assessment.id && a.student_id === studentId
      );
      return at ? Number(at.total_score) : "-";
    } else if (assessment.type === "network_lab" || assessment.type === "diagram_lab") {
      const lab = labSubmissions.find(
        (l) => l.assessment_id === assessment.id && l.student_id === studentId
      );
      return lab && lab.grade !== null ? Number(lab.grade) : "-";
    } else {
      const sub = submissions.find(
        (s) => s.assessment_id === assessment.id && s.student_id === studentId
      );
      return sub && sub.grade !== null ? Number(sub.grade) : "-";
    }
  }

  // Export Excel dengan header 2 baris (merged cells: Nama Matakuliah di baris 1, Jenis Ujian di baris 2)
  async function handleExportExcel() {
    if (filteredStudents.length === 0 || courseGroups.length === 0) {
      alert("Tidak ada data nilai untuk diekspor.");
      return;
    }
    const XLSX = await import("xlsx");

    const row1: (string | number)[] = ["No", "NIM", "Nama", "Prodi"];
    const row2: (string | number)[] = ["", "", "", ""];
    const merges: XLSXType.Range[] = [
      { s: { r: 0, c: 0 }, e: { r: 1, c: 0 } }, // No
      { s: { r: 0, c: 1 }, e: { r: 1, c: 1 } }, // NIM
      { s: { r: 0, c: 2 }, e: { r: 1, c: 2 } }, // Nama
      { s: { r: 0, c: 3 }, e: { r: 1, c: 3 } }, // Prodi
    ];

    let colIdx = 4;
    courseGroups.forEach((grp) => {
      const courseTitle = `${grp.course.name} (${grp.course.code} - ${grp.course.kelas || "Kelas A"})`;
      if (grp.assessments.length === 0) {
        row1.push(courseTitle);
        row2.push("(Belum ada ujian)");
        colIdx += 1;
      } else {
        const startCol = colIdx;
        grp.assessments.forEach((asmt, idx) => {
          row1.push(idx === 0 ? courseTitle : "");
          const jenis =
            asmt.type === "quiz"
              ? "Quiz"
              : asmt.type === "network_lab"
              ? "Praktikum Jaringan"
              : "Penugasan";
          row2.push(`${asmt.title} (${jenis})`);
          colIdx += 1;
        });
        if (grp.assessments.length > 1) {
          merges.push({
            s: { r: 0, c: startCol },
            e: { r: 0, c: colIdx - 1 },
          });
        }
      }
    });

    const dataRows: (string | number)[][] = filteredStudents.map((s, idx) => {
      const line: (string | number)[] = [
        idx + 1,
        s.nim || "-",
        s.full_name,
        s.prodi || "-",
      ];
      courseGroups.forEach((grp) => {
        if (grp.assessments.length === 0) {
          line.push("-");
        } else {
          grp.assessments.forEach((asmt) => {
            line.push(getScore(s.id, grp.course.id, asmt));
          });
        }
      });
      return line;
    });

    const aoa = [row1, row2, ...dataRows];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws["!merges"] = merges;
    ws["!cols"] = [
      { wch: 5 },
      { wch: 15 },
      { wch: 26 },
      { wch: 20 },
      ...Array.from({ length: colIdx - 4 }, () => ({ wch: 20 })),
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Rekap_Nilai");
    XLSX.writeFile(wb, `rekap_nilai_keseluruhan.xlsx`);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <Award className="w-6 h-6 text-indigo-600" />
            Rekap Keseluruhan Nilai
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            {isStudent
              ? "Lihat seluruh nilai ujian & penugasan Anda pada semua matakuliah yang diikuti."
              : "Lihat keseluruhan nilai mahasiswa pada semua matakuliah beserta jenis ujiannya."}
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportExcel}
          disabled={filteredStudents.length === 0 || courseGroups.length === 0}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold shadow-xs cursor-pointer shrink-0"
        >
          <Download className="w-4 h-4" />
          Export Rekap Nilai (.xlsx)
        </button>
      </div>

      {/* Filter Bar (untuk Dosen & Super Admin) */}
      {!isStudent && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-wrap gap-3 items-center">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama, NIM, atau prodi..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>

          <select
            value={selectedCourseId}
            onChange={(e) => setSelectedCourseId(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
          >
            <option value="all">Semua Matakuliah ({courses.length})</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} - {c.name} ({c.kelas || "Kelas A"})
              </option>
            ))}
          </select>

          <select
            value={prodiFilter}
            onChange={(e) => setProdiFilter(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
          >
            <option value="all">Semua Prodi</option>
            {uniqueProdi.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <select
            value={kelasFilter}
            onChange={(e) => setKelasFilter(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
          >
            <option value="all">Semua Kelas</option>
            {uniqueKelas.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>

          <select
            value={angkatanFilter}
            onChange={(e) => setAngkatanFilter(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
          >
            <option value="all">Semua Angkatan</option>
            {uniqueAngkatan.map((a) => (
              <option key={a} value={a}>
                Angkatan {a}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Tabel Rekap Nilai 2-Level Header */}
      {courseGroups.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
          <FileSpreadsheet className="w-10 h-10 text-slate-300 mx-auto mb-3" />
          <p className="font-medium text-slate-700">Belum ada matakuliah</p>
          <p className="text-sm text-slate-500 mt-1">
            Data nilai akan tampil di sini setelah matakuliah dan asesmen tersedia.
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                {/* BARIS HEADER 1: No | NIM | Nama | Prodi | Nama Matakuliah 1, 2, 3 */}
                <tr className="bg-indigo-50 text-indigo-950 border-b border-slate-200">
                  <th
                    rowSpan={2}
                    className="px-3.5 py-3 font-bold border-r border-slate-200 whitespace-nowrap text-center"
                  >
                    No
                  </th>
                  <th
                    rowSpan={2}
                    className="px-3.5 py-3 font-bold border-r border-slate-200 whitespace-nowrap"
                  >
                    NIM
                  </th>
                  <th
                    rowSpan={2}
                    className="px-3.5 py-3 font-bold border-r border-slate-200 whitespace-nowrap"
                  >
                    Nama
                  </th>
                  <th
                    rowSpan={2}
                    className="px-3.5 py-3 font-bold border-r border-slate-200 whitespace-nowrap"
                  >
                    Prodi
                  </th>
                  {courseGroups.map((grp) => (
                    <th
                      key={grp.course.id}
                      colSpan={grp.colSpan}
                      className="px-3.5 py-2.5 font-bold text-center border-r border-slate-200 whitespace-nowrap"
                    >
                      <div>{grp.course.name}</div>
                      <div className="text-[10px] font-medium text-indigo-700">
                        {grp.course.code} · {grp.course.kelas || "Kelas A"}
                      </div>
                    </th>
                  ))}
                </tr>

                {/* BARIS HEADER 2: Jenis Ujian di bawah masing-masing Matakuliah */}
                <tr className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  {courseGroups.map((grp) =>
                    grp.assessments.length === 0 ? (
                      <th
                        key={`${grp.course.id}_empty`}
                        className="px-3 py-2 text-center font-normal italic text-slate-400 border-r border-slate-200 whitespace-nowrap"
                      >
                        Belum ada ujian
                      </th>
                    ) : (
                      grp.assessments.map((asmt) => (
                        <th
                          key={asmt.id}
                          className="px-3 py-2 text-center font-semibold border-r border-slate-200 whitespace-nowrap"
                        >
                          <div>{asmt.title}</div>
                          <div className="text-[10px] font-normal text-slate-400">
                            {asmt.type === "quiz"
                              ? "Quiz / Ujian"
                              : asmt.type === "network_lab"
                              ? "Praktikum Jaringan"
                              : "Penugasan"}
                          </div>
                        </th>
                      ))
                    )
                  )}
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100">
                {filteredStudents.length === 0 ? (
                  <tr>
                    <td
                      colSpan={
                        4 + courseGroups.reduce((sum, g) => sum + g.colSpan, 0)
                      }
                      className="px-5 py-8 text-center text-slate-500"
                    >
                      Tidak ada data mahasiswa yang cocok.
                    </td>
                  </tr>
                ) : (
                  filteredStudents.map((s, idx) => (
                    <tr key={s.id} className="hover:bg-slate-50">
                      <td className="px-3.5 py-3 text-center font-mono text-slate-500 border-r border-slate-100">
                        {idx + 1}
                      </td>
                      <td className="px-3.5 py-3 font-mono font-semibold text-slate-700 border-r border-slate-100 whitespace-nowrap">
                        <div>{s.nim || "-"}</div>
                        {(s.angkatan || extractAngkatanFromNim(s.nim)) && (
                          <div className="text-[10px] font-sans text-amber-700 font-semibold">
                            Angk. {s.angkatan || extractAngkatanFromNim(s.nim)}
                          </div>
                        )}
                      </td>
                      <td className="px-3.5 py-3 font-medium text-slate-900 border-r border-slate-100 whitespace-nowrap">
                        <div>{s.full_name}</div>
                        {s.kelas && (
                          <div className="text-[10px] text-indigo-600 font-semibold">
                            {s.kelas}
                          </div>
                        )}
                      </td>
                      <td className="px-3.5 py-3 text-slate-700 border-r border-slate-100 whitespace-nowrap">
                        {s.prodi || "-"}
                      </td>
                      {courseGroups.map((grp) =>
                        grp.assessments.length === 0 ? (
                          <td
                            key={`${s.id}_${grp.course.id}_empty`}
                            className="px-3 py-3 text-center text-slate-400 border-r border-slate-100"
                          >
                            -
                          </td>
                        ) : (
                          grp.assessments.map((asmt) => {
                            const val = getScore(s.id, grp.course.id, asmt);
                            return (
                              <td
                                key={`${s.id}_${asmt.id}`}
                                className="px-3 py-3 text-center font-mono border-r border-slate-100 whitespace-nowrap"
                              >
                                {val !== "-" ? (
                                  <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 font-bold">
                                    {val}
                                  </span>
                                ) : (
                                  <span className="text-slate-400">-</span>
                                )}
                              </td>
                            );
                          })
                        )
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
