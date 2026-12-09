"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { extractFaceEmbeddingFromFile } from "@/lib/faceVerify";
import type { Profile } from "@/types/database";
import {
  Camera,
  Upload,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";

const MAX_BYTES = 2 * 1024 * 1024; // 2 MB

export default function StudentFacePhotoClient({ profile }: { profile: Profile }) {
  const router = useRouter();
  const [photoUrl, setPhotoUrl] = useState<string | null>(profile.face_photo_url || null);
  const [hasTrainingData, setHasTrainingData] = useState<boolean>(
    Array.isArray(profile.face_embedding) && profile.face_embedding.length >= 10
  );

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<{
    type: "success" | "error" | "info";
    text: string;
  } | null>(null);
  const [processing, setProcessing] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function handleDeletePhoto() {
    if (!confirm("Hapus foto profile Anda? Jika tidak ada foto profile, sistem akan menggunakan 3 sudut kamera pra-ujian sebagai data training.")) {
      return;
    }
    setDeleting(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/student/face-photo", { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) {
        setStatusMsg({ type: "error", text: data.error || "Gagal menghapus foto profile." });
      } else {
        setPhotoUrl(null);
        setHasTrainingData(false);
        setSelectedFile(null);
        setPreviewUrl(null);
        setStatusMsg({
          type: "success",
          text: "Foto profile berhasil dihapus. Anda dapat mengunggah foto baru kapan saja.",
        });
        router.refresh();
      }
    } catch {
      setStatusMsg({ type: "error", text: "Terjadi kesalahan jaringan saat menghapus foto." });
    } finally {
      setDeleting(false);
    }
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    setStatusMsg(null);
    if (!file) return;

    if (!["image/jpeg", "image/jpg", "image/png", "image/webp"].includes(file.type.toLowerCase())) {
      setStatusMsg({
        type: "error",
        text: "Format file tidak didukung. Gunakan foto JPG, PNG, atau WebP.",
      });
      setSelectedFile(null);
      setPreviewUrl(null);
      return;
    }

    if (file.size > MAX_BYTES) {
      const sizeMb = (file.size / (1024 * 1024)).toFixed(2);
      setStatusMsg({
        type: "error",
        text: `Ukuran file terlalu besar (${sizeMb} MB). Maksimal ukuran foto adalah 2 MB.`,
      });
      setSelectedFile(null);
      setPreviewUrl(null);
      return;
    }

    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  }

  async function handleUploadAndTrain(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedFile) return;

    setProcessing(true);
    setStatusMsg({
      type: "info",
      text: "Sedang memindai wajah & mengekstrak data training 3D (MediaPipe AI)...",
    });

    // 1. Ekstrak data training wajah 3D dari foto menggunakan MediaPipe FaceLandmarker
    const extraction = await extractFaceEmbeddingFromFile(selectedFile);
    if (!extraction.ok || !extraction.embedding) {
      setProcessing(false);
      setStatusMsg({
        type: "error",
        text: extraction.error || "Wajah tidak dapat dideteksi pada foto.",
      });
      return;
    }

    setStatusMsg({
      type: "info",
      text: `Wajah terverifikasi (${extraction.embedding.length} parameter 3D)! Mengunggah foto ke server...`,
    });

    // 2. Upload foto (<= 2 MB) + embedding ke backend
    try {
      const fd = new FormData();
      fd.append("file", selectedFile);
      fd.append("embedding", JSON.stringify(extraction.embedding));

      const res = await fetch("/api/student/face-photo", {
        method: "POST",
        body: fd,
      });
      const data = await res.json();

      if (!res.ok) {
        setStatusMsg({
          type: "error",
          text: data.error || "Gagal menyimpan foto wajah.",
        });
      } else {
        setPhotoUrl(data.face_photo_url);
        setHasTrainingData(true);
        setSelectedFile(null);
        setPreviewUrl(null);
        setStatusMsg({
          type: "success",
          text: "Berhasil! Foto wajah & data training AI 3D sudah tersimpan dan aktif digunakan untuk verifikasi ujian.",
        });
        router.refresh();
      }
    } catch {
      setStatusMsg({ type: "error", text: "Terjadi kesalahan jaringan saat mengunggah." });
    } finally {
      setProcessing(false);
    }
  }

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
          <Camera className="w-6 h-6 text-indigo-600" />
          Foto Profile
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          Unggah, ubah, atau hapus foto profile Anda (maksimal <strong>2 MB</strong>). Foto ini
          digunakan bersama pengambilan 3 sudut kamera pra-ujian sebagai data training verifikasi
          wajah saat ujian.
        </p>
      </div>

      {/* Status Foto Profile Saat Ini */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs flex flex-col sm:flex-row items-center gap-5">
        <div className="w-28 h-28 rounded-2xl bg-slate-100 border border-slate-200 overflow-hidden flex items-center justify-center shrink-0">
          {photoUrl ? (
            <img
              src={photoUrl}
              alt="Foto Profile"
              className="w-full h-full object-cover"
            />
          ) : (
            <Camera className="w-10 h-10 text-slate-300" />
          )}
        </div>
        <div className="flex-1 space-y-2 text-center sm:text-left">
          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
            <h2 className="font-bold text-slate-900">{profile.full_name}</h2>
            {profile.nim && (
              <span className="font-mono text-xs bg-slate-100 text-slate-600 px-2 py-0.5 rounded">
                {profile.nim}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
            {hasTrainingData ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold">
                <ShieldCheck className="w-4 h-4" />
                Foto Profile &amp; Data Training Aktif
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold">
                <AlertCircle className="w-4 h-4" />
                Belum Upload Foto Profile
              </span>
            )}
            {photoUrl && (
              <button
                type="button"
                onClick={handleDeletePhoto}
                disabled={deleting || processing}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {deleting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                Hapus Foto
              </button>
            )}
          </div>
          <p className="text-xs text-slate-500">
            Pastikan wajah menghadap lurus ke depan, pencahayaan terang, tidak menggunakan masker,
            dan hanya terdapat 1 wajah pada foto.
          </p>
        </div>
      </div>

      {/* Form Upload / Ubah Foto (Maks 2 MB) */}
      <form
        onSubmit={handleUploadAndTrain}
        className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4"
      >
        <h3 className="font-semibold text-slate-900 flex items-center gap-2 text-sm">
          <Sparkles className="w-4 h-4 text-indigo-600" />
          {photoUrl ? "Ubah Foto Profile" : "Upload Foto Profile"}
        </h3>

        <div className="border-2 border-dashed border-slate-300 rounded-xl p-5 text-center space-y-3">
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handleFileChange}
            className="block w-full text-sm text-slate-600 file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-indigo-600 file:text-white hover:file:bg-indigo-700 cursor-pointer"
          />
          <p className="text-[11px] text-slate-500">
            Format: JPG, PNG, atau WebP · Kapasitas maksimal <strong>2 MB</strong>.
          </p>

          {previewUrl && selectedFile && (
            <div className="pt-2 flex flex-col items-center gap-2">
              <img
                src={previewUrl}
                alt="Preview Foto"
                className="w-40 h-40 object-cover rounded-2xl border border-indigo-200 shadow-xs"
              />
              <p className="text-xs text-slate-600">
                {selectedFile.name} ({(selectedFile.size / 1024).toFixed(0)} KB)
              </p>
            </div>
          )}
        </div>

        {statusMsg && (
          <div
            className={`p-3.5 rounded-xl text-xs font-semibold flex items-start gap-2 ${
              statusMsg.type === "success"
                ? "bg-emerald-50 border border-emerald-200 text-emerald-800"
                : statusMsg.type === "error"
                ? "bg-red-50 border border-red-200 text-red-800"
                : "bg-indigo-50 border border-indigo-200 text-indigo-800"
            }`}
          >
            {statusMsg.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : statusMsg.type === "error" ? (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <Loader2 className="w-4 h-4 shrink-0 mt-0.5 animate-spin" />
            )}
            <span>{statusMsg.text}</span>
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={!selectedFile || processing}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
          >
            {processing ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Upload className="w-4 h-4" />
            )}
            {processing ? "Memproses Training AI..." : "Simpan & Latih Deteksi Wajah"}
          </button>
        </div>
      </form>
    </div>
  );
}
