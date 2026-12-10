"use client";

import { useRef, useState } from "react";
import type {
  DiagramData,
  DiagramEdge,
  DiagramNode,
  DiagramShapeType,
} from "@/types/database";
import {
  MousePointer2,
  Trash2,
  ZoomIn,
  ZoomOut,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";

interface Props {
  value: DiagramData;
  onChange?: (next: DiagramData) => void;
  readOnly?: boolean;
  heightClass?: string;
}

interface SymbolItem {
  shape: DiagramShapeType;
  title: string;
  defaultText: string;
  w: number;
  h: number;
  fill: string;
}

// Kumpulan simbol penting (Flowchart, Activity, Use Case, ERD, Struktur Organisasi) bergaya Draw.io
const SYMBOLS: SymbolItem[] = [
  { shape: "fc_process", title: "Kotak / Proses / Entity", defaultText: "Teks", w: 132, h: 52, fill: "#ffffff" },
  { shape: "act_action", title: "Kotak Membulat / Action", defaultText: "Aktivitas", w: 136, h: 50, fill: "#ffffff" },
  { shape: "uc_usecase", title: "Oval / Use Case / Atribut", defaultText: "Oval", w: 136, h: 56, fill: "#ffffff" },
  { shape: "fc_terminator", title: "Kapsul / Start-End", defaultText: "Mulai", w: 118, h: 44, fill: "#ffffff" },
  { shape: "fc_decision", title: "Belah Ketupat / Decision / Relasi", defaultText: "Kondisi?", w: 112, h: 76, fill: "#ffffff" },
  { shape: "fc_io", title: "Jajar Genjang / Input-Output", defaultText: "Input", w: 132, h: 50, fill: "#ffffff" },
  { shape: "fc_document", title: "Dokumen", defaultText: "Dokumen", w: 126, h: 56, fill: "#ffffff" },
  { shape: "erd_weak_entity", title: "Kotak Ganda / Weak Entity", defaultText: "Entitas", w: 132, h: 54, fill: "#ffffff" },
  { shape: "erd_key_attribute", title: "Primary Key (Garis Bawah)", defaultText: "id_key", w: 116, h: 46, fill: "#ffffff" },
  { shape: "uc_actor", title: "Aktor (Use Case)", defaultText: "Aktor", w: 68, h: 96, fill: "#ffffff" },
  { shape: "act_initial", title: "Initial Node (Mulai Activity)", defaultText: "", w: 30, h: 30, fill: "#0f172a" },
  { shape: "act_final", title: "Final Node (Selesai Activity)", defaultText: "", w: 34, h: 34, fill: "#0f172a" },
  { shape: "act_fork", title: "Fork / Join Bar", defaultText: "", w: 126, h: 10, fill: "#0f172a" },
  { shape: "uc_system", title: "System Boundary / Swimlane", defaultText: "Sistem", w: 260, h: 240, fill: "#ffffff" },
];

const CANVAS_W = 1600;
const CANVAS_H = 1000;

type Tool = "select" | "arrow_solid" | "arrow_dashed" | "arrow_both" | "line_plain" | "delete";

export const EMPTY_DIAGRAM: DiagramData = {
  kind: "flowchart",
  nodes: [],
  edges: [],
};

export function parseDiagramJson(raw?: string | null): DiagramData {
  if (!raw) return EMPTY_DIAGRAM;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.nodes) && Array.isArray(parsed.edges)) {
      return {
        kind: parsed.kind || "flowchart",
        nodes: parsed.nodes,
        edges: parsed.edges,
      };
    }
  } catch {
    // ignore
  }
  return EMPTY_DIAGRAM;
}

export default function DiagramEditorCanvas({
  value,
  onChange,
  readOnly = false,
  heightClass = "h-[520px]",
}: Props) {
  const [tool, setTool] = useState<Tool>("select");
  const [zoom, setZoom] = useState<number>(1);
  const [leftCollapsed, setLeftCollapsed] = useState<boolean>(false);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [connectStartId, setConnectStartId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);

  // Inline editing saat DOUBLE KLIK pada simbol atau panah/garis
  const [editingNodeId, setEditingNodeId] = useState<string | null>(null);
  const [editingEdgeId, setEditingEdgeId] = useState<string | null>(null);
  const [inlineText, setInlineText] = useState<string>("");

  const canvasRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const dragOffsetRef = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  const didDragRef = useRef<boolean>(false);

  const nodes = value.nodes || [];
  const edges = value.edges || [];

  function emit(next: Partial<DiagramData>) {
    if (readOnly || !onChange) return;
    onChange({
      kind: value.kind || "flowchart",
      nodes: next.nodes ?? nodes,
      edges: next.edges ?? edges,
    });
  }

  function addShape(item: SymbolItem) {
    if (readOnly) return;
    const sc = scrollRef.current;
    const baseX = sc ? (sc.scrollLeft + 140) / zoom : 140;
    const baseY = sc ? (sc.scrollTop + 90) / zoom : 90;
    const id = `dn_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const newNode: DiagramNode = {
      id,
      shape: item.shape,
      label: item.defaultText,
      x: Math.min(CANVAS_W - item.w - 20, Math.round(baseX + ((nodes.length * 36) % 260))),
      y: Math.min(CANVAS_H - item.h - 20, Math.round(baseY + ((nodes.length * 32) % 200))),
      w: item.w,
      h: item.h,
      fill: item.fill,
    };
    const isContainer = item.shape === "act_swimlane" || item.shape === "uc_system";
    const nextNodes = isContainer ? [newNode, ...nodes] : [...nodes, newNode];
    emit({ nodes: nextNodes });
    setSelectedNodeId(id);
    setSelectedEdgeId(null);
    setTool("select");
  }

  function commitInlineNode() {
    if (!editingNodeId) return;
    emit({
      nodes: nodes.map((n) => (n.id === editingNodeId ? { ...n, label: inlineText } : n)),
    });
    setEditingNodeId(null);
  }

  function commitInlineEdge() {
    if (!editingEdgeId) return;
    emit({
      edges: edges.map((e) => (e.id === editingEdgeId ? { ...e, label: inlineText } : e)),
    });
    setEditingEdgeId(null);
  }

  function handleNodeClick(node: DiagramNode) {
    if (didDragRef.current) {
      didDragRef.current = false;
      return;
    }

    if (tool === "delete") {
      if (readOnly) return;
      emit({
        nodes: nodes.filter((n) => n.id !== node.id),
        edges: edges.filter((e) => e.sourceId !== node.id && e.targetId !== node.id),
      });
      if (selectedNodeId === node.id) setSelectedNodeId(null);
      return;
    }

    if (
      tool === "arrow_solid" ||
      tool === "arrow_dashed" ||
      tool === "arrow_both" ||
      tool === "line_plain"
    ) {
      if (readOnly) return;
      if (!connectStartId) {
        setConnectStartId(node.id);
      } else if (connectStartId === node.id) {
        setConnectStartId(null);
      } else {
        const edgeId = `de_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
        const newEdge: DiagramEdge = {
          id: edgeId,
          sourceId: connectStartId,
          targetId: node.id,
          label: "",
          style: tool === "arrow_dashed" ? "dashed" : "solid",
          arrow:
            tool === "line_plain"
              ? "none"
              : tool === "arrow_both"
              ? "both"
              : "end",
        };
        emit({ edges: [...edges, newEdge] });
        setConnectStartId(null);
        setSelectedEdgeId(edgeId);
        setSelectedNodeId(null);
      }
      return;
    }

    setSelectedNodeId(node.id);
    setSelectedEdgeId(null);
  }

  function handleNodeDoubleClick(node: DiagramNode) {
    if (readOnly) return;
    if (
      node.shape === "act_initial" ||
      node.shape === "act_final" ||
      node.shape === "act_fork"
    ) {
      return;
    }
    setEditingEdgeId(null);
    setEditingNodeId(node.id);
    setInlineText(node.label || "");
  }

  function handleEdgeDoubleClick(edge: DiagramEdge) {
    if (readOnly) return;
    setEditingNodeId(null);
    setEditingEdgeId(edge.id);
    setInlineText(edge.label || "");
  }

  function handlePointerDownNode(e: React.PointerEvent, node: DiagramNode) {
    if (readOnly || tool !== "select" || editingNodeId === node.id) return;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const px = (e.clientX - rect.left) / zoom;
    const py = (e.clientY - rect.top) / zoom;
    dragOffsetRef.current = { dx: px - node.x, dy: py - node.y };
    didDragRef.current = false;
    setDraggingId(node.id);
    setSelectedNodeId(node.id);
    setSelectedEdgeId(null);
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  }

  function handlePointerMoveNode(e: React.PointerEvent, node: DiagramNode) {
    if (draggingId !== node.id || readOnly) return;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const px = (e.clientX - rect.left) / zoom;
    const py = (e.clientY - rect.top) / zoom;
    const nx = Math.max(8, Math.min(CANVAS_W - node.w - 8, Math.round(px - dragOffsetRef.current.dx)));
    const ny = Math.max(8, Math.min(CANVAS_H - node.h - 8, Math.round(py - dragOffsetRef.current.dy)));
    if (Math.abs(nx - node.x) > 2 || Math.abs(ny - node.y) > 2) {
      didDragRef.current = true;
    }
    emit({
      nodes: nodes.map((n) => (n.id === node.id ? { ...n, x: nx, y: ny } : n)),
    });
  }

  function handlePointerUpNode(e: React.PointerEvent) {
    if (draggingId) {
      try {
        (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      setDraggingId(null);
    }
  }

  function renderPaletteIcon(shape: DiagramShapeType) {
    const s = "#334155";
    switch (shape) {
      case "fc_process":
      case "erd_entity":
        return (
          <svg viewBox="0 0 36 24" className="w-7 h-5">
            <rect x="3" y="4" width="30" height="16" fill="none" stroke={s} strokeWidth="1.6" />
          </svg>
        );
      case "act_action":
        return (
          <svg viewBox="0 0 36 24" className="w-7 h-5">
            <rect x="3" y="4" width="30" height="16" rx="5" fill="none" stroke={s} strokeWidth="1.6" />
          </svg>
        );
      case "uc_usecase":
      case "erd_attribute":
        return (
          <svg viewBox="0 0 36 24" className="w-7 h-5">
            <ellipse cx="18" cy="12" rx="15" ry="9" fill="none" stroke={s} strokeWidth="1.6" />
          </svg>
        );
      case "fc_terminator":
        return (
          <svg viewBox="0 0 36 24" className="w-7 h-5">
            <rect x="3" y="5" width="30" height="14" rx="7" fill="none" stroke={s} strokeWidth="1.6" />
          </svg>
        );
      case "fc_decision":
      case "act_decision":
      case "erd_relationship":
        return (
          <svg viewBox="0 0 36 24" className="w-7 h-5">
            <polygon points="18,2 33,12 18,22 3,12" fill="none" stroke={s} strokeWidth="1.6" />
          </svg>
        );
      case "fc_io":
        return (
          <svg viewBox="0 0 36 24" className="w-7 h-5">
            <polygon points="8,4 33,4 28,20 3,20" fill="none" stroke={s} strokeWidth="1.6" />
          </svg>
        );
      case "fc_document":
        return (
          <svg viewBox="0 0 36 24" className="w-7 h-5">
            <path d="M4,4 L32,4 L32,18 Q25,14 18,18 T4,18 Z" fill="none" stroke={s} strokeWidth="1.6" />
          </svg>
        );
      case "erd_weak_entity":
        return (
          <svg viewBox="0 0 36 24" className="w-7 h-5">
            <rect x="3" y="3" width="30" height="18" fill="none" stroke={s} strokeWidth="1.5" />
            <rect x="6" y="6" width="24" height="12" fill="none" stroke={s} strokeWidth="1.2" />
          </svg>
        );
      case "erd_key_attribute":
        return (
          <svg viewBox="0 0 36 24" className="w-7 h-5">
            <ellipse cx="18" cy="12" rx="15" ry="9" fill="none" stroke={s} strokeWidth="1.5" />
            <line x1="10" y1="15" x2="26" y2="15" stroke={s} strokeWidth="1.5" />
          </svg>
        );
      case "uc_actor":
        return (
          <svg viewBox="0 0 24 28" className="w-6 h-6">
            <circle cx="12" cy="5" r="3.2" fill="none" stroke={s} strokeWidth="1.5" />
            <line x1="12" y1="8.5" x2="12" y2="18" stroke={s} strokeWidth="1.5" />
            <line x1="6" y1="12" x2="18" y2="12" stroke={s} strokeWidth="1.5" />
            <line x1="12" y1="18" x2="7" y2="25" stroke={s} strokeWidth="1.5" />
            <line x1="12" y1="18" x2="17" y2="25" stroke={s} strokeWidth="1.5" />
          </svg>
        );
      case "act_initial":
        return (
          <svg viewBox="0 0 24 24" className="w-5 h-5">
            <circle cx="12" cy="12" r="7" fill={s} />
          </svg>
        );
      case "act_final":
        return (
          <svg viewBox="0 0 24 24" className="w-5 h-5">
            <circle cx="12" cy="12" r="8" fill="none" stroke={s} strokeWidth="1.6" />
            <circle cx="12" cy="12" r="4.5" fill={s} />
          </svg>
        );
      case "act_fork":
        return (
          <svg viewBox="0 0 36 24" className="w-7 h-5">
            <rect x="3" y="10" width="30" height="4" rx="1" fill={s} />
          </svg>
        );
      case "uc_system":
      case "act_swimlane":
        return (
          <svg viewBox="0 0 36 24" className="w-7 h-5">
            <rect x="4" y="2" width="28" height="20" fill="none" stroke={s} strokeWidth="1.5" strokeDasharray="3 2" />
            <line x1="4" y1="7" x2="32" y2="7" stroke={s} strokeWidth="1.2" />
          </svg>
        );
    }
  }

  function renderShapeVisual(n: DiagramNode) {
    const fill = n.fill || "#ffffff";
    const stroke = selectedNodeId === n.id ? "#2563eb" : "#1e293b";
    const sw = selectedNodeId === n.id ? 2.2 : 1.5;

    switch (n.shape) {
      case "fc_terminator":
        return (
          <svg width={n.w} height={n.h} className="overflow-visible">
            <rect x={2} y={2} width={n.w - 4} height={n.h - 4} rx={(n.h - 4) / 2} fill={fill} stroke={stroke} strokeWidth={sw} />
          </svg>
        );
      case "fc_process":
      case "erd_entity":
        return (
          <svg width={n.w} height={n.h} className="overflow-visible">
            <rect x={2} y={2} width={n.w - 4} height={n.h - 4} rx={2} fill={fill} stroke={stroke} strokeWidth={sw} />
          </svg>
        );
      case "erd_weak_entity":
        return (
          <svg width={n.w} height={n.h} className="overflow-visible">
            <rect x={2} y={2} width={n.w - 4} height={n.h - 4} rx={2} fill={fill} stroke={stroke} strokeWidth={sw} />
            <rect x={7} y={7} width={n.w - 14} height={n.h - 14} rx={1} fill="none" stroke={stroke} strokeWidth={1.2} />
          </svg>
        );
      case "fc_decision":
      case "act_decision":
      case "erd_relationship":
        return (
          <svg width={n.w} height={n.h} className="overflow-visible">
            <polygon
              points={`${n.w / 2},2 ${n.w - 2},${n.h / 2} ${n.w / 2},${n.h - 2} 2,${n.h / 2}`}
              fill={fill}
              stroke={stroke}
              strokeWidth={sw}
            />
          </svg>
        );
      case "fc_io":
        return (
          <svg width={n.w} height={n.h} className="overflow-visible">
            <polygon
              points={`18,2 ${n.w - 2},2 ${n.w - 18},${n.h - 2} 2,${n.h - 2}`}
              fill={fill}
              stroke={stroke}
              strokeWidth={sw}
            />
          </svg>
        );
      case "fc_document":
        return (
          <svg width={n.w} height={n.h} className="overflow-visible">
            <path
              d={`M2,2 L${n.w - 2},2 L${n.w - 2},${n.h - 12} Q${n.w * 0.75},${n.h - 22} ${n.w / 2},${n.h - 10} T2,${n.h - 10} Z`}
              fill={fill}
              stroke={stroke}
              strokeWidth={sw}
            />
          </svg>
        );
      case "act_initial":
        return (
          <svg width={n.w} height={n.h}>
            <circle cx={n.w / 2} cy={n.h / 2} r={n.w / 2 - 3} fill="#0f172a" stroke={stroke} strokeWidth={sw} />
          </svg>
        );
      case "act_final":
        return (
          <svg width={n.w} height={n.h}>
            <circle cx={n.w / 2} cy={n.h / 2} r={n.w / 2 - 3} fill="#ffffff" stroke="#0f172a" strokeWidth={2} />
            <circle cx={n.w / 2} cy={n.h / 2} r={n.w / 2 - 8} fill="#0f172a" />
          </svg>
        );
      case "act_action":
        return (
          <svg width={n.w} height={n.h}>
            <rect x={2} y={2} width={n.w - 4} height={n.h - 4} rx={12} fill={fill} stroke={stroke} strokeWidth={sw} />
          </svg>
        );
      case "act_fork":
        return (
          <svg width={n.w} height={n.h}>
            <rect x={1} y={1} width={n.w - 2} height={n.h - 2} rx={2} fill="#0f172a" />
          </svg>
        );
      case "act_swimlane":
      case "uc_system":
        return (
          <svg width={n.w} height={n.h}>
            <rect
              x={2}
              y={2}
              width={n.w - 4}
              height={n.h - 4}
              rx={4}
              fill={fill}
              fillOpacity={0.6}
              stroke={stroke}
              strokeWidth={sw}
              strokeDasharray={n.shape === "uc_system" ? "6 4" : undefined}
            />
            <line x1={2} y1={26} x2={n.w - 2} y2={26} stroke={stroke} strokeWidth={1.2} />
          </svg>
        );
      case "uc_actor":
        return (
          <svg width={n.w} height={n.h}>
            <circle cx={n.w / 2} cy={15} r={10} fill="#ffffff" stroke={stroke} strokeWidth={1.8} />
            <line x1={n.w / 2} y1={25} x2={n.w / 2} y2={56} stroke={stroke} strokeWidth={1.8} />
            <line x1={n.w / 2 - 17} y1={36} x2={n.w / 2 + 17} y2={36} stroke={stroke} strokeWidth={1.8} />
            <line x1={n.w / 2} y1={56} x2={n.w / 2 - 15} y2={76} stroke={stroke} strokeWidth={1.8} />
            <line x1={n.w / 2} y1={56} x2={n.w / 2 + 15} y2={76} stroke={stroke} strokeWidth={1.8} />
          </svg>
        );
      case "uc_usecase":
      case "erd_attribute":
      case "erd_key_attribute":
        return (
          <svg width={n.w} height={n.h}>
            <ellipse cx={n.w / 2} cy={n.h / 2} rx={n.w / 2 - 2} ry={n.h / 2 - 2} fill={fill} stroke={stroke} strokeWidth={sw} />
          </svg>
        );
    }
  }

  return (
    <div className={`flex flex-col bg-[#f1f3f4] rounded-xl border border-slate-300 overflow-hidden ${heightClass}`}>
      {/* TOOLBAR ATAS MINIMALIS ALA DRAW.IO */}
      <div className="bg-white border-b border-slate-200 px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 shrink-0 text-xs">
        <div className="flex items-center gap-1.5">
          {!readOnly && (
            <>
              <button
                type="button"
                onClick={() => setLeftCollapsed(!leftCollapsed)}
                className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
                title={leftCollapsed ? "Tampilkan Panel Simbol" : "Minimize Panel Simbol"}
              >
                {leftCollapsed ? (
                  <PanelLeftOpen className="w-4 h-4" />
                ) : (
                  <PanelLeftClose className="w-4 h-4" />
                )}
              </button>
              <div className="w-px h-4 bg-slate-200" />
              <button
                type="button"
                onClick={() => {
                  setTool("select");
                  setConnectStartId(null);
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-medium cursor-pointer ${
                  tool === "select"
                    ? "bg-blue-50 text-blue-700 border border-blue-200"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                <MousePointer2 className="w-3.5 h-3.5" /> Pilih
              </button>
              <button
                type="button"
                onClick={() => {
                  setTool("delete");
                  setConnectStartId(null);
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-medium cursor-pointer ${
                  tool === "delete"
                    ? "bg-red-50 text-red-700 border border-red-200"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                <Trash2 className="w-3.5 h-3.5" /> Hapus
              </button>
              <span className="hidden sm:inline text-[11px] text-slate-400 pl-2">
                Double-klik simbol atau panah untuk mengubah teks
              </span>
            </>
          )}
          {readOnly && (
            <span className="text-xs font-semibold text-slate-600 px-1">
              Preview Diagram (Mode Lihat Saja)
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.1).toFixed(2))))}
            className="p-1 rounded hover:bg-slate-100 text-slate-600 cursor-pointer"
            title="Zoom Out"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span className="font-mono text-[11px] text-slate-700 w-10 text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(1.5, Number((z + 0.1).toFixed(2))))}
            className="p-1 rounded hover:bg-slate-100 text-slate-600 cursor-pointer"
            title="Zoom In"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* BODY: SIDEBAR SIMBOL DI KIRI (BISA DI-MINIMIZE) + KANVAS GRID PUTIH ALA DRAW.IO */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {!readOnly && !leftCollapsed && (
          <aside className="w-52 bg-[#f8f9fa] border-r border-slate-200 overflow-y-auto shrink-0 p-2.5 space-y-3 select-none">
            <div>
              <p className="text-[11px] font-bold text-slate-600 mb-2 px-1">Umum</p>
              <div className="grid grid-cols-4 gap-1">
                {SYMBOLS.map((item) => (
                  <button
                    key={item.shape}
                    type="button"
                    onClick={() => addShape(item)}
                    title={item.title}
                    className="h-10 rounded-lg bg-white hover:bg-blue-50 border border-transparent hover:border-blue-300 flex items-center justify-center cursor-pointer transition"
                  >
                    {renderPaletteIcon(item.shape)}
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-2 border-t border-slate-200">
              <p className="text-[11px] font-bold text-slate-600 mb-2 px-1">
                Panah &amp; Garis
              </p>
              <div className="grid grid-cols-4 gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setTool("arrow_solid");
                    setConnectStartId(null);
                  }}
                  title="Panah (Klik 2 simbol untuk menghubungkan)"
                  className={`h-10 rounded-lg flex items-center justify-center cursor-pointer border transition ${
                    tool === "arrow_solid"
                      ? "bg-blue-100 border-blue-400"
                      : "bg-white border-transparent hover:bg-blue-50 hover:border-blue-300"
                  }`}
                >
                  <svg viewBox="0 0 32 20" className="w-6 h-5">
                    <line x1="4" y1="16" x2="26" y2="4" stroke="#334155" strokeWidth="1.6" />
                    <polygon points="28,3 21,4 25,9" fill="#334155" />
                  </svg>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTool("arrow_dashed");
                    setConnectStartId(null);
                  }}
                  title="Panah Putus-Putus (<<include>> / <<extend>>)"
                  className={`h-10 rounded-lg flex items-center justify-center cursor-pointer border transition ${
                    tool === "arrow_dashed"
                      ? "bg-blue-100 border-blue-400"
                      : "bg-white border-transparent hover:bg-blue-50 hover:border-blue-300"
                  }`}
                >
                  <svg viewBox="0 0 32 20" className="w-6 h-5">
                    <line x1="4" y1="16" x2="26" y2="4" stroke="#334155" strokeWidth="1.6" strokeDasharray="3 2" />
                    <polygon points="28,3 21,4 25,9" fill="#334155" />
                  </svg>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTool("line_plain");
                    setConnectStartId(null);
                  }}
                  title="Garis Lurus (ERD / Struktur Organisasi)"
                  className={`h-10 rounded-lg flex items-center justify-center cursor-pointer border transition ${
                    tool === "line_plain"
                      ? "bg-blue-100 border-blue-400"
                      : "bg-white border-transparent hover:bg-blue-50 hover:border-blue-300"
                  }`}
                >
                  <svg viewBox="0 0 32 20" className="w-6 h-5">
                    <line x1="4" y1="16" x2="28" y2="4" stroke="#334155" strokeWidth="1.8" />
                  </svg>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTool("arrow_both");
                    setConnectStartId(null);
                  }}
                  title="Panah Dua Arah"
                  className={`h-10 rounded-lg flex items-center justify-center cursor-pointer border transition ${
                    tool === "arrow_both"
                      ? "bg-blue-100 border-blue-400"
                      : "bg-white border-transparent hover:bg-blue-50 hover:border-blue-300"
                  }`}
                >
                  <svg viewBox="0 0 32 20" className="w-6 h-5">
                    <line x1="6" y1="15" x2="26" y2="5" stroke="#334155" strokeWidth="1.6" />
                    <polygon points="28,4 21,5 25,9" fill="#334155" />
                    <polygon points="4,16 11,15 7,11" fill="#334155" />
                  </svg>
                </button>
              </div>
              {tool !== "select" && tool !== "delete" && (
                <p className="mt-2 text-[10px] text-blue-700 bg-blue-50 border border-blue-200 rounded-lg px-2 py-1">
                  {connectStartId
                    ? "Klik simbol tujuan untuk menghubungkan."
                    : "Klik simbol asal, lalu klik simbol tujuan."}
                </p>
              )}
            </div>
          </aside>
        )}

        {/* LEMBAR KERJA KERTAS GRID KOTAK PUTIH ALA DRAW.IO */}
        <div
          ref={scrollRef}
          className="flex-1 overflow-auto bg-[#eceff1] p-4 sm:p-6 relative"
        >
          <div
            ref={canvasRef}
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setSelectedNodeId(null);
                setSelectedEdgeId(null);
                if (editingNodeId) commitInlineNode();
                if (editingEdgeId) commitInlineEdge();
              }
            }}
            style={{
              width: CANVAS_W * zoom,
              height: CANVAS_H * zoom,
              position: "relative",
              backgroundColor: "#ffffff",
              boxShadow: "0 1px 6px rgba(15, 23, 42, 0.12)",
              backgroundImage:
                "linear-gradient(to right, #e2e8f0 1px, transparent 1px), linear-gradient(to bottom, #e2e8f0 1px, transparent 1px)",
              backgroundSize: `${20 * zoom}px ${20 * zoom}px`,
            }}
          >
            <div
              style={{
                width: CANVAS_W,
                height: CANVAS_H,
                transform: `scale(${zoom})`,
                transformOrigin: "0 0",
                position: "relative",
              }}
            >
              {/* SVG LAYER: PANAH & GARIS (DOUBLE KLIK UNTUK EDIT TEKS PANAH) */}
              <svg
                width={CANVAS_W}
                height={CANVAS_H}
                className="absolute inset-0 pointer-events-none"
              >
                <defs>
                  <marker
                    id="dio-arrow-end"
                    viewBox="0 0 10 10"
                    refX="9"
                    refY="5"
                    markerWidth="7"
                    markerHeight="7"
                    orient="auto"
                  >
                    <path d="M 0 1 L 10 5 L 0 9 z" fill="#1e293b" />
                  </marker>
                  <marker
                    id="dio-arrow-start"
                    viewBox="0 0 10 10"
                    refX="1"
                    refY="5"
                    markerWidth="7"
                    markerHeight="7"
                    orient="auto"
                  >
                    <path d="M 10 1 L 0 5 L 10 9 z" fill="#1e293b" />
                  </marker>
                </defs>

                {edges.map((edge) => {
                  const s = nodes.find((n) => n.id === edge.sourceId);
                  const t = nodes.find((n) => n.id === edge.targetId);
                  if (!s || !t) return null;
                  const x1 = s.x + s.w / 2;
                  const y1 = s.y + s.h / 2;
                  const x2 = t.x + t.w / 2;
                  const y2 = t.y + t.h / 2;
                  const mx = (x1 + x2) / 2;
                  const my = (y1 + y2) / 2;
                  const isSel = selectedEdgeId === edge.id;

                  return (
                    <g
                      key={edge.id}
                      className="pointer-events-auto cursor-pointer"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        if (tool === "delete" && !readOnly) {
                          emit({ edges: edges.filter((x) => x.id !== edge.id) });
                          if (selectedEdgeId === edge.id) setSelectedEdgeId(null);
                        } else {
                          setSelectedEdgeId(edge.id);
                          setSelectedNodeId(null);
                        }
                      }}
                      onDoubleClick={(ev) => {
                        ev.stopPropagation();
                        handleEdgeDoubleClick(edge);
                      }}
                    >
                      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth={16} />
                      <line
                        x1={x1}
                        y1={y1}
                        x2={x2}
                        y2={y2}
                        stroke={isSel ? "#2563eb" : "#1e293b"}
                        strokeWidth={isSel ? 2.6 : 1.7}
                        strokeDasharray={edge.style === "dashed" ? "6 4" : undefined}
                        markerEnd={
                          edge.arrow === "end" || edge.arrow === "both"
                            ? "url(#dio-arrow-end)"
                            : undefined
                        }
                        markerStart={
                          edge.arrow === "both" ? "url(#dio-arrow-start)" : undefined
                        }
                      />
                      {edge.label && editingEdgeId !== edge.id && (
                        <g>
                          <rect
                            x={mx - Math.max(22, edge.label.length * 4)}
                            y={my - 11}
                            width={Math.max(44, edge.label.length * 8)}
                            height={20}
                            rx={3}
                            fill="#ffffff"
                            stroke="#cbd5e1"
                          />
                          <text
                            x={mx}
                            y={my + 3}
                            textAnchor="middle"
                            fontSize="11"
                            fontWeight="600"
                            fill="#1e293b"
                          >
                            {edge.label}
                          </text>
                        </g>
                      )}
                    </g>
                  );
                })}
              </svg>

              {/* INPUT INLINE EDIT TEKS PANAH SAAT DOUBLE KLIK */}
              {editingEdgeId &&
                (() => {
                  const ed = edges.find((e) => e.id === editingEdgeId);
                  if (!ed) return null;
                  const s = nodes.find((n) => n.id === ed.sourceId);
                  const t = nodes.find((n) => n.id === ed.targetId);
                  if (!s || !t) return null;
                  const mx = (s.x + s.w / 2 + t.x + t.w / 2) / 2;
                  const my = (s.y + s.h / 2 + t.y + t.h / 2) / 2;
                  return (
                    <input
                      autoFocus
                      type="text"
                      value={inlineText}
                      onChange={(e) => setInlineText(e.target.value)}
                      onBlur={commitInlineEdge}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") commitInlineEdge();
                        if (e.key === "Escape") setEditingEdgeId(null);
                      }}
                      placeholder="Label panah..."
                      style={{
                        position: "absolute",
                        left: mx - 60,
                        top: my - 13,
                        width: 120,
                        zIndex: 30,
                      }}
                      className="px-2 py-0.5 text-center text-xs font-semibold bg-white border-2 border-blue-500 rounded shadow-md focus:outline-none text-slate-900"
                    />
                  );
                })()}

              {/* LAYER SIMBOL (DOUBLE KLIK UNTUK EDIT TEKS LANGSUNG DI TEMPAT) */}
              {nodes.map((node) => {
                const isContainer =
                  node.shape === "act_swimlane" || node.shape === "uc_system";
                const isActor = node.shape === "uc_actor";
                const isConnectStart = connectStartId === node.id;
                const isEditing = editingNodeId === node.id;

                return (
                  <div
                    key={node.id}
                    onPointerDown={(e) => handlePointerDownNode(e, node)}
                    onPointerMove={(e) => handlePointerMoveNode(e, node)}
                    onPointerUp={handlePointerUpNode}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleNodeClick(node);
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      handleNodeDoubleClick(node);
                    }}
                    style={{
                      position: "absolute",
                      left: node.x,
                      top: node.y,
                      width: node.w,
                      height: node.h,
                      touchAction: "none",
                      zIndex: isEditing ? 30 : isContainer ? 1 : 5,
                    }}
                    className={`select-none ${
                      readOnly
                        ? "cursor-default"
                        : tool === "select"
                        ? "cursor-grab active:cursor-grabbing"
                        : "cursor-pointer"
                    } ${isConnectStart ? "ring-2 ring-blue-500 rounded" : ""}`}
                  >
                    {renderShapeVisual(node)}

                    {node.shape !== "act_initial" &&
                      node.shape !== "act_final" &&
                      node.shape !== "act_fork" && (
                        <div
                          className={`absolute inset-0 flex px-2 text-center ${
                            isEditing ? "pointer-events-auto" : "pointer-events-none"
                          } ${
                            isContainer
                              ? "items-start justify-center pt-1"
                              : isActor
                              ? "items-end justify-center pb-0.5"
                              : "items-center justify-center"
                          }`}
                        >
                          {isEditing ? (
                            <input
                              autoFocus
                              type="text"
                              value={inlineText}
                              onChange={(e) => setInlineText(e.target.value)}
                              onBlur={commitInlineNode}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") commitInlineNode();
                                if (e.key === "Escape") setEditingNodeId(null);
                              }}
                              onClick={(e) => e.stopPropagation()}
                              className="w-full max-w-[92%] px-1.5 py-0.5 text-center text-[11px] font-semibold bg-white border-2 border-blue-500 rounded shadow focus:outline-none text-slate-900"
                            />
                          ) : (
                            <span
                              className={`text-[11px] font-semibold text-slate-900 leading-tight break-words ${
                                node.shape === "erd_key_attribute" ? "underline" : ""
                              }`}
                            >
                              {node.label}
                            </span>
                          )}
                        </div>
                      )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
