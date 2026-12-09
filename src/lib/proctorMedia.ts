"use client";

/**
 * Shared client-side media manager agar stream Kamera (getUserMedia) dan
 * izin Screenshot Layar Sistem (getDisplayMedia) tetap aktif tanpa putus
 * saat transisi dari halaman Pra-Mulai ke halaman Pengerjaan Ujian/Praktikum.
 */

let cameraStream: MediaStream | null = null;
let screenStream: MediaStream | null = null;
let hiddenScreenVideo: HTMLVideoElement | null = null;

export function getActiveCameraStream(): MediaStream | null {
  if (cameraStream && cameraStream.getVideoTracks().some((t) => t.readyState === "live")) {
    return cameraStream;
  }
  return null;
}

export function getActiveScreenStream(): MediaStream | null {
  if (screenStream && screenStream.getVideoTracks().some((t) => t.readyState === "live")) {
    return screenStream;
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
    video: { facingMode: "user", width: { ideal: 320 }, height: { ideal: 240 } },
    audio: false,
  });
  cameraStream = stream;
  return stream;
}

export async function requestScreenCaptureStream(): Promise<MediaStream> {
  const existing = getActiveScreenStream();
  if (existing) return existing;

  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getDisplayMedia) {
    throw new Error("Browser tidak mendukung fitur screenshot layar sistem.");
  }

  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: {
      width: { ideal: 1280 },
      height: { ideal: 720 },
      frameRate: { ideal: 2, max: 5 },
    },
    audio: false,
  });

  screenStream = stream;

  // Attach ke hidden <video> agar bisa langsung di-capture ke canvas kapan saja
  if (typeof document !== "undefined") {
    if (!hiddenScreenVideo) {
      hiddenScreenVideo = document.createElement("video");
      hiddenScreenVideo.muted = true;
      hiddenScreenVideo.playsInline = true;
    }
    hiddenScreenVideo.srcObject = stream;
    await hiddenScreenVideo.play().catch(() => {});
  }

  return stream;
}

export function captureWebcamSnapshot(videoEl: HTMLVideoElement | null): string | undefined {
  if (!videoEl || videoEl.readyState < 2 || typeof document === "undefined") return undefined;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 240;
    canvas.height = 180;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;
    ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.55);
  } catch {
    return undefined;
  }
}

export function captureScreenSnapshot(): string | undefined {
  if (
    !hiddenScreenVideo ||
    !getActiveScreenStream() ||
    hiddenScreenVideo.readyState < 2 ||
    typeof document === "undefined"
  ) {
    return undefined;
  }
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 480;
    canvas.height = 270;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;
    ctx.drawImage(hiddenScreenVideo, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.52);
  } catch {
    return undefined;
  }
}

export function stopAllProctorStreams() {
  if (cameraStream) {
    cameraStream.getTracks().forEach((t) => t.stop());
    cameraStream = null;
  }
  if (screenStream) {
    screenStream.getTracks().forEach((t) => t.stop());
    screenStream = null;
  }
  if (hiddenScreenVideo) {
    hiddenScreenVideo.srcObject = null;
  }
}
