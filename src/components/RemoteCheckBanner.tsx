"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { detectRemoteEnvironment, type RemoteCheckResult } from "@/lib/remoteCheck";
import {
  ShieldAlert,
  ShieldCheck,
  RefreshCw,
  Loader2,
  ChevronsRight,
  CheckCircle2,
} from "lucide-react";

interface Props {
  onStatusChange?: (blocked: boolean, reasons: string[]) => void;
}

export default function RemoteCheckBanner({ onStatusChange }: Props) {
  const [result, setResult] = useState<RemoteCheckResult>({
    checked: false,
    isRemote: false,
    reasons: [],
  });
  const [checking, setChecking] = useState(true);

  // Verifikasi Interaksi Manusia (Anti-Agent AI Behavioral Slider)
  const [humanVerified, setHumanVerified] = useState(false);
  const [sliderPct, setSliderPct] = useState(0);
  const [botWarning, setBotWarning] = useState<string | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    startTime: number;
    moveCount: number;
    untrusted: boolean;
  }>({ active: false, startTime: 0, moveCount: 0, untrusted: false });

  const onStatusChangeRef = useRef(onStatusChange);
  useEffect(() => {
    onStatusChangeRef.current = onStatusChange;
  }, [onStatusChange]);

  const runCheck = useCallback(async () => {
    setChecking(true);
    setHumanVerified(false);
    setSliderPct(0);
    setBotWarning(null);
    onStatusChangeRef.current?.(true, ["Memeriksa keamanan browser..."]);
    const res = await detectRemoteEnvironment();
    setResult(res);
    setChecking(false);
    // Tetap blokir sampai remote aman DAN slider verifikasi manusia selesai digeser
    if (res.isRemote) {
      onStatusChangeRef.current?.(true, res.reasons);
    } else {
      onStatusChangeRef.current?.(true, ["Geser tombol verifikasi manusia di atas untuk memulai."]);
    }
  }, []);

  useEffect(() => {
    runCheck();
  }, [runCheck]);

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (humanVerified || result.isRemote) return;
    if (!e.isTrusted) {
      setBotWarning(
        "Terdeteksi klik sintetis (non-manusia / Agent AI). Akses diblokir."
      );
      onStatusChangeRef.current?.(true, ["Interaksi sintetis / Agent AI terdeteksi."]);
      return;
    }
    setBotWarning(null);
    dragStateRef.current = {
      active: true,
      startTime: performance.now(),
      moveCount: 0,
      untrusted: false,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragStateRef.current.active || humanVerified) return;
    if (!e.isTrusted) {
      dragStateRef.current.untrusted = true;
    }
    const track = trackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    const usableWidth = Math.max(1, rect.width - 48);
    const rawX = e.clientX - rect.left - 24;
    const pct = Math.max(0, Math.min(100, (rawX / usableWidth) * 100));
    dragStateRef.current.moveCount += 1;
    setSliderPct(pct);

    if (pct >= 94) {
      const elapsed = performance.now() - dragStateRef.current.startTime;
      const moves = dragStateRef.current.moveCount;
      const untrusted = dragStateRef.current.untrusted;
      dragStateRef.current.active = false;

      if (untrusted || moves < 4 || elapsed < 90) {
        setSliderPct(0);
        setBotWarning(
          "Gerakan terlalu instan / sintetis (terindikasi Agent AI atau skrip automasi). Geser secara alami dengan mouse atau jari Anda."
        );
        onStatusChangeRef.current?.(true, ["Pola geser sintetis / Agent AI terdeteksi."]);
        return;
      }

      setSliderPct(100);
      setHumanVerified(true);
      setBotWarning(null);
      onStatusChangeRef.current?.(false, []);
    }
  }

  function handlePointerUp() {
    if (!dragStateRef.current.active) return;
    dragStateRef.current.active = false;
    if (!humanVerified) {
      setSliderPct(0);
    }
  }

  if (checking) {
    return (
      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-2.5 text-xs text-slate-600">
        <Loader2 className="w-4 h-4 animate-spin text-indigo-600 shrink-0" />
        Memeriksa keamanan browser (deteksi Remote Desktop, CDP, &amp; Agent AI)...
      </div>
    );
  }

  if (result.isRemote) {
    return (
      <div className="p-4 rounded-xl bg-red-50 border-2 border-red-300 text-red-900 space-y-2.5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-bold text-red-900">
                Akses Ujian Diblokir — Browser dalam Kondisi Remote / Agent AI!
              </p>
              <p className="text-xs text-red-800 mt-0.5">
                Sistem mendeteksi browser Anda diakses secara remote, terhubung ke Chrome
                DevTools/CDP, atau dikendalikan oleh Agent AI (AnyDesk / TeamViewer / RDP /
                Automasi). Tutup DevTools/sesi remote terlebih dahulu, lalu klik{" "}
                <strong>Cek Ulang</strong>.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={runCheck}
            className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Cek Ulang
          </button>
        </div>
        <ul className="list-disc pl-6 text-xs text-red-800 space-y-0.5">
          {result.reasons.map((r, i) => (
            <li key={i}>{r}</li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-3 text-xs">
      <div className="flex items-center justify-between gap-2 text-emerald-800">
        <span className="inline-flex items-center gap-2 font-semibold">
          <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
          Pemeriksaan Remote Browser &amp; CDP: Aman
        </span>
        <button
          type="button"
          onClick={runCheck}
          className="text-[11px] font-semibold text-emerald-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
        >
          <RefreshCw className="w-3 h-3" /> Cek Ulang
        </button>
      </div>

      {/* Verifikasi Interaksi Manusia (Geser Slider) */}
      {humanVerified ? (
        <div className="px-3 py-2 rounded-lg bg-emerald-600 text-white font-semibold flex items-center justify-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          Verifikasi Manusia Berhasil — Anda dapat memulai ujian
        </div>
      ) : (
        <div className="space-y-1.5">
          <div
            ref={trackRef}
            className="relative h-11 rounded-xl bg-white border-2 border-indigo-200 overflow-hidden select-none flex items-center justify-center"
            style={{ touchAction: "none" }}
          >
            <div
              className="absolute left-0 top-0 bottom-0 bg-indigo-100/80 transition-[width] duration-75"
              style={{ width: `calc(${sliderPct}% + 24px)` }}
            />
            <span className="relative z-10 text-xs font-semibold text-slate-500 pointer-events-none">
              Geser ke kanan untuk verifikasi manusia →
            </span>
            <div
              role="slider"
              aria-label="Geser untuk verifikasi manusia"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(sliderPct)}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              style={{
                left: `calc(${sliderPct}% - ${(sliderPct / 100) * 48}px)`,
                touchAction: "none",
              }}
              className="absolute top-0.5 bottom-0.5 w-11 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white flex items-center justify-center shadow cursor-grab active:cursor-grabbing z-20"
            >
              <ChevronsRight className="w-5 h-5" />
            </div>
          </div>
          {botWarning && (
            <p className="text-[11px] text-red-700 font-semibold">{botWarning}</p>
          )}
        </div>
      )}
    </div>
  );
}
