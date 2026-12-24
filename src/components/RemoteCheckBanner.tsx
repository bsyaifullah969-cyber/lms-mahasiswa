"use client";

import { useEffect, useState, useCallback } from "react";
import { detectRemoteEnvironment, type RemoteCheckResult } from "@/lib/remoteCheck";
import { ShieldAlert, ShieldCheck, RefreshCw, Loader2 } from "lucide-react";

interface Props {
  onStatusChange?: (isRemote: boolean, reasons: string[]) => void;
}

export default function RemoteCheckBanner({ onStatusChange }: Props) {
  const [result, setResult] = useState<RemoteCheckResult>({
    checked: false,
    isRemote: false,
    reasons: [],
  });
  const [checking, setChecking] = useState(true);

  const runCheck = useCallback(async () => {
    setChecking(true);
    const res = await detectRemoteEnvironment();
    setResult(res);
    setChecking(false);
    onStatusChange?.(res.isRemote, res.reasons);
  }, [onStatusChange]);

  useEffect(() => {
    runCheck();
  }, [runCheck]);

  if (checking) {
    return (
      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-2.5 text-xs text-slate-600">
        <Loader2 className="w-4 h-4 animate-spin text-indigo-600 shrink-0" />
        Memeriksa keamanan browser (deteksi Remote Desktop / Remote Browser)...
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
                Akses Ujian Diblokir — Browser dalam Kondisi Remote!
              </p>
              <p className="text-xs text-red-800 mt-0.5">
                Sistem mendeteksi browser atau perangkat Anda sedang diakses secara remote
                (RDP / AnyDesk / TeamViewer / Remote Control / Automasi). Matikan sesi remote
                terlebih dahulu, lalu klik <strong>Cek Ulang</strong> untuk memulai ujian.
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
    <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2 text-xs text-emerald-800">
      <span className="inline-flex items-center gap-2 font-semibold">
        <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
        Pemeriksaan Remote Browser: Aman (Tidak terdeteksi sesi remote / automasi)
      </span>
      <button
        type="button"
        onClick={runCheck}
        className="text-[11px] font-semibold text-emerald-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
      >
        <RefreshCw className="w-3 h-3" /> Cek Ulang
      </button>
    </div>
  );
}
