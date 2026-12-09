/**
 * Helper akademik: ekstraksi Angkatan dari 2 digit pertama NIM
 * serta format Tahun Ajaran Aktif (Ganjil/Genap + Tahun).
 */
export function extractAngkatanFromNim(nim?: string | null): string | null {
  if (!nim) return null;
  const digits = nim.replace(/\D/g, "");
  if (digits.length < 2) return null;
  const prefix2 = digits.slice(0, 2);
  return `20${prefix2}`;
}

export function formatAcademicTerm(
  semesterType?: "Ganjil" | "Genap" | string | null,
  academicYear?: string | null
): string {
  const sem = semesterType === "Genap" ? "Genap" : "Ganjil";
  const yr = (academicYear || "2025/2026").trim();
  return `${sem} ${yr}`;
}
