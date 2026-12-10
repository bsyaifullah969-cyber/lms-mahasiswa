"use client";

import { useEffect, useRef, useState } from "react";
import type { DiagramData } from "@/types/database";
import { Loader2 } from "lucide-react";

interface Props {
  value: DiagramData;
  onChange?: (next: DiagramData) => void;
  readOnly?: boolean;
  heightClass?: string;
}

const EMPTY_MXFILE_XML =
  '<mxfile host="embed.diagrams.net"><diagram id="page1" name="Page-1"><mxGraphModel dx="1000" dy="600" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="850" pageHeight="1100"><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>';

export const EMPTY_DIAGRAM: DiagramData = {
  kind: "flowchart",
  nodes: [],
  edges: [],
  mxXml: "",
};

export function parseDiagramJson(raw?: string | null): DiagramData {
  if (!raw) return EMPTY_DIAGRAM;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      return {
        kind: parsed.kind || "flowchart",
        nodes: Array.isArray(parsed.nodes) ? parsed.nodes : [],
        edges: Array.isArray(parsed.edges) ? parsed.edges : [],
        mxXml: typeof parsed.mxXml === "string" ? parsed.mxXml : "",
      };
    }
  } catch {
    // Jika raw langsung berupa XML mxfile
    if (raw.trim().startsWith("<mxfile") || raw.trim().startsWith("<mxGraphModel")) {
      return { ...EMPTY_DIAGRAM, mxXml: raw };
    }
  }
  return EMPTY_DIAGRAM;
}

/**
 * Integrasi Resmi Draw.io (https://embed.diagrams.net/) menggunakan protokol postMessage JSON.
 * - Mode Edit: fitur penuh app.diagrams.net (drag & drop simbol, Text, panah siku 90° yang dapat disesuaikan,
 *   double-klik edit simbol & panah, hapus via Delete, zoom, undo/redo, Flowchart/UML/ERD/dll.)
 *   dengan auto-save otomatis ke LMS.
 * - Mode Lihat Saja (readOnly): viewer interaktif (zoom/geser) untuk review dosen & pasca pengumpulan.
 */
export default function DiagramEditorCanvas({
  value,
  onChange,
  readOnly = false,
  heightClass = "h-[600px]",
}: Props) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [ready, setReady] = useState(false);
  const [savedIndicator, setSavedIndicator] = useState(false);

  const latestValueRef = useRef(value);
  const onChangeRef = useRef(onChange);
  const initializedRef = useRef(false);

  useEffect(() => {
    latestValueRef.current = value;
  }, [value]);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const iframeSrc = readOnly
    ? "https://embed.diagrams.net/?embed=1&proto=json&spin=1&chrome=0&nav=1&lang=id&noSaveBtn=1&noExitBtn=1"
    : "https://embed.diagrams.net/?embed=1&proto=json&spin=1&ui=kennedy&lang=id&noSaveBtn=1&noExitBtn=1&saveAndExit=0&libraries=1&configure=1";

  useEffect(() => {
    initializedRef.current = false;
    setReady(false);

    const handleMessage = (evt: MessageEvent) => {
      if (
        !iframeRef.current ||
        evt.source !== iframeRef.current.contentWindow ||
        typeof evt.data !== "string" ||
        evt.data.length === 0
      ) {
        return;
      }

      let msg: { event?: string; xml?: string };
      try {
        msg = JSON.parse(evt.data);
      } catch {
        return;
      }

      if (msg.event === "configure") {
        // Konfigurasi tampilan agar bersih: sembunyikan menubar atas (Berkas/Sunting/Lihat/Susun/Ekstra/Bantuan)
        // dan langsung fokus ke toolbar & simbol penting
        iframeRef.current.contentWindow?.postMessage(
          JSON.stringify({
            action: "configure",
            config: {
              defaultLibraries: "general;flowchart;uml;er",
              enabledLibraries: ["general", "flowchart", "uml", "er", "arrows2"],
              compressXml: false,
              css: ".geMenubarContainer, .geMenubar { display: none !important; height: 0 !important; min-height: 0 !important; overflow: hidden !important; } .geToolbarContainer { top: 0 !important; } .geSidebarContainer, .geDiagramContainer, .geFormatContainer, .geHsplit { top: 38px !important; }",
            },
          }),
          "*"
        );
      } else if (msg.event === "init") {
        initializedRef.current = true;
        setReady(true);
        const xmlToLoad = latestValueRef.current.mxXml?.trim() || EMPTY_MXFILE_XML;
        iframeRef.current.contentWindow?.postMessage(
          JSON.stringify({
            action: "load",
            autosave: readOnly ? 0 : 1,
            xml: xmlToLoad,
          }),
          "*"
        );
      } else if (
        (msg.event === "autosave" || msg.event === "save") &&
        typeof msg.xml === "string" &&
        !readOnly
      ) {
        onChangeRef.current?.({
          ...latestValueRef.current,
          mxXml: msg.xml,
        });
        setSavedIndicator(true);
        setTimeout(() => setSavedIndicator(false), 1200);
      }
    };

    window.addEventListener("message", handleMessage);
    return () => {
      window.removeEventListener("message", handleMessage);
    };
  }, [readOnly]);

  // Jika dalam mode readOnly atau berpindah soal Quiz (value.mxXml berubah dari luar), muat ulang XML ke iframe
  const lastLoadedXmlRef = useRef<string | undefined>(value.mxXml);
  useEffect(() => {
    if (!initializedRef.current || !iframeRef.current?.contentWindow) return;
    if (readOnly && value.mxXml !== lastLoadedXmlRef.current) {
      lastLoadedXmlRef.current = value.mxXml;
      iframeRef.current.contentWindow.postMessage(
        JSON.stringify({
          action: "load",
          autosave: 0,
          xml: value.mxXml?.trim() || EMPTY_MXFILE_XML,
        }),
        "*"
      );
    }
  }, [readOnly, value.mxXml]);

  return (
    <div
      className={`relative w-full bg-white rounded-xl border border-slate-300 overflow-hidden ${heightClass}`}
    >
      {!ready && (
        <div className="absolute inset-0 z-10 bg-slate-50 flex flex-col items-center justify-center gap-2 text-slate-600">
          <Loader2 className="w-7 h-7 animate-spin text-indigo-600" />
          <p className="text-xs font-semibold">Memuat Editor Draw.io (diagrams.net)...</p>
        </div>
      )}

      {savedIndicator && !readOnly && (
        <div className="absolute top-2 right-2 z-20 px-2.5 py-1 rounded-lg bg-emerald-600/90 text-white text-[10px] font-bold shadow pointer-events-none">
          Tersimpan otomatis ✓
        </div>
      )}

      <iframe
        ref={iframeRef}
        src={iframeSrc}
        title="Simulasi Diagram Draw.io"
        className="w-full h-full border-0 block"
        allow="clipboard-read; clipboard-write"
      />
    </div>
  );
}
