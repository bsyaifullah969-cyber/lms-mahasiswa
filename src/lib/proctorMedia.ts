"use client";

/**
 * Shared client-side media manager untuk Kamera Pengawas & Screenshot Otomatis LMS
 * (tanpa meminta izin screen-share dari mahasiswa — screenshot halaman LMS diambil
 * secara otomatis menggunakan html2canvas-pro dan dikirim ke backend /api/proctor/snapshot).
 */

let cameraStream: MediaStream | null = null;

export function getActiveCameraStream(): MediaStream | null {
  if (cameraStream && cameraStream.getVideoTracks().some((t) => t.readyState === "live")) {
    return cameraStream;
  }
  return null;
}

export async function ensureCameraStream(): Promise<MediaStream> {
  const existing = getActiveCameraStream();
  if (existing) return existing;

  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    throw new Error("Browser tidak mendukung akses kamera.");
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: "user", width: { ideal: 480 }, height: { ideal: 360 } },
    audio: false,
  });
  cameraStream = stream;
  return stream;
}

export function captureWebcamSnapshot(videoEl: HTMLVideoElement | null): string | undefined {
  if (!videoEl || videoEl.readyState < 2 || typeof document === "undefined") return undefined;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 260;
    canvas.height = 195;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;
    ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.58);
  } catch {
    return undefined;
  }
}

/**
 * Mengambil screenshot halaman LMS secara otomatis di latar belakang tanpa popup izin ke mahasiswa.
 */
export async function captureLmsPageScreenshot(): Promise<string | undefined> {
  if (typeof document === "undefined") return undefined;
  try {
    const { default: html2canvas } = await import("html2canvas-pro");
    const canvas = await html2canvas(document.body, {
      scale: 0.4,
      useCORS: true,
      logging: false,
      windowWidth: document.documentElement.clientWidth,
      windowHeight: document.documentElement.clientHeight,
      width: document.documentElement.clientWidth,
      height: document.documentElement.clientHeight,
      x: window.scrollX,
      y: window.scrollY,
    });
    return canvas.toDataURL("image/jpeg", 0.5);
  } catch {
    return undefined;
  }
}

/**
 * Mengirim bukti pelanggaran (foto kamera + screenshot halaman LMS) langsung ke Backend API LMS.
 */
export async function sendProctorEvidenceToBackend(payload: {
  targetType: "quiz" | "lab";
  attemptId?: string;
  assessmentId?: string;
  event: string;
  detail: string;
  webcam_snapshot?: string;
  screen_snapshot?: string;
}): Promise<void> {
  try {
    await fetch("/api/proctor/snapshot", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    // non-fatal; client state already logs it
  }
}

export function stopAllProctorStreams() {
  if (cameraStream) {
    cameraStream.getTracks().forEach((t) => t.stop());
    cameraStream = null;
  }
}
