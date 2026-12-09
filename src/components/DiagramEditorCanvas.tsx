"use client";

import { useRef, useState } from "react";
import type {
  DiagramData,
  DiagramEdge,
  DiagramKind,
  DiagramNode,
  DiagramShapeType,
} from "@/types/database";
import {
  MousePointer2,
  ArrowRight,
  Minus,
  Trash2,
  ZoomIn,
  ZoomOut,
  Plus,
  GitCommitHorizontal,
} from "lucide-react";

interface Props {
  value: DiagramData;
  onChange?: (next: DiagramData) => void;
  readOnly?: boolean;
  heightClass?: string;
}

interface PaletteItem {
  shape: DiagramShapeType;
  label: string;
  defaultText: string;
  w: number;
  h: number;
  fill: string;
}

const PALETTES: Record<DiagramKind, { title: string; items: PaletteItem[] }> = {
  flowchart: {
    title: "Flowchart",
    items: [
      { shape: "fc_terminator", label: "Start / End", defaultText: "Mulai", w: 120, h: 48, fill: "#dcfce7" },
      { shape: "fc_process", label: "Proses", defaultText: "Proses Data", w: 136, h: 56, fill: "#e0e7ff" },
      { shape: "fc_decision", label: "Decision", defaultText: "Valid?", w: 116, h: 80, fill: "#fef3c7" },
      { shape: "fc_io", label: "Input / Output", defaultText: "Input Data", w: 136, h: 52, fill: "#e0f2fe" },
      { shape: "fc_document", label: "Dokumen", defaultText: "Laporan", w: 130, h: 58, fill: "#f3e8ff" },
    ],
  },
  activity: {
    title: "Activity Diagram",
    items: [
      { shape: "act_initial", label: "Initial Node", defaultText: "", w: 32, h: 32, fill: "#0f172a" },
      { shape: "act_final", label: "Final Node", defaultText: "", w: 36, h: 36, fill: "#0f172a" },
      { shape: "act_action", label: "Action", defaultText: "Pilih Menu", w: 140, h: 50, fill: "#dbeafe" },
      { shape: "act_decision", label: "Decision/Merge", defaultText: "Cek?", w: 96, h: 72, fill: "#fef3c7" },
      { shape: "act_fork", label: "Fork / Join", defaultText: "", w: 130, h: 12, fill: "#1e293b" },
      { shape: "act_swimlane", label: "Swimlane", defaultText: "Aktor / Sistem", w: 220, h: 260, fill: "#f8fafc" },
    ],
  },
  usecase: {
    title: "Use Case",
    items: [
      { shape: "uc_actor", label: "Actor", defaultText: "Mahasiswa", w: 72, h: 100, fill: "#ffffff" },
      { shape: "uc_usecase", label: "Use Case", defaultText: "Login Sistem", w: 150, h: 64, fill: "#eef2ff" },
      { shape: "uc_system", label: "System Boundary", defaultText: "Sistem LMS", w: 280, h: 280, fill: "#f8fafc" },
    ],
  },
  erd: {
    title: "ERD",
    items: [
      { shape: "erd_entity", label: "Entity", defaultText: "MAHASISWA", w: 136, h: 52, fill: "#dbeafe" },
      { shape: "erd_weak_entity", label: "Weak Entity", defaultText: "NILAI", w: 136, h: 56, fill: "#e0e7ff" },
      { shape: "erd_attribute", label: "Atribut", defaultText: "nama", w: 112, h: 46, fill: "#fef9c3" },
      { shape: "erd_key_attribute", label: "Primary Key", defaultText: "nim", w: 112, h: 46, fill: "#fde68a" },
      { shape: "erd_relationship", label: "Relasi", defaultText: "Mengambil", w: 126, h: 74, fill: "#dcfce7" },
    ],
  },
};

const CANVAS_W = 1600;
const CANVAS_H = 1000;

type Tool = "select" | "arrow_solid" | "arrow_dashed" | "line_plain" | "delete";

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
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [connectStartId, setConnectStartId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);

  const canvasRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const dragOffsetRef = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });

  const kind: DiagramKind = value.kind || "flowchart";
  const nodes = value.nodes || [];
  const edges = value.edges || [];

  function emit(next: Partial<DiagramData>) {
    if (readOnly || !onChange) return;
    onChange({
      kind: next.kind ?? kind,
      nodes: next.nodes ?? nodes,
      edges: next.edges ?? edges,
    });
  }

  function addShape(item: PaletteItem) {
    if (readOnly) return;
    const sc = scrollRef.current;
    const baseX = sc ? (sc.scrollLeft + 120) / zoom : 120;
    const baseY = sc ? (sc.scrollTop + 90) / zoom : 90;
    const id = `dn_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const newNode: DiagramNode = {
      id,
      shape: item.shape,
      label: item.defaultText,
      x: Math.min(CANVAS_W - item.w - 20, Math.round(baseX + ((nodes.length * 40) % 280))),
      y: Math.min(CANVAS_H - item.h - 20, Math.round(baseY + ((nodes.length * 35) % 200))),
      w: item.w,
      h: item.h,
      fill: item.fill,
    };
    // Container shapes (swimlane/system) stay at the back
    const isContainer = item.shape === "act_swimlane" || item.shape === "uc_system";
    const nextNodes = isContainer ? [newNode, ...nodes] : [...nodes, newNode];
    emit({ nodes: nextNodes });
    setSelectedNodeId(id);
    setSelectedEdgeId(null);
    setTool("select");
  }

  function handleNodeClick(node: DiagramNode) {
    if (tool === "delete") {
      if (readOnly) return;
      emit({
        nodes: nodes.filter((n) => n.id !== node.id),
        edges: edges.filter((e) => e.sourceId !== node.id && e.targetId !== node.id),
      });
      if (selectedNodeId === node.id) setSelectedNodeId(null);
      return;
    }

    if (tool === "arrow_solid" || tool === "arrow_dashed" || tool === "line_plain") {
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
          label: tool === "arrow_dashed" ? "<<include>>" : "",
          style: tool === "arrow_dashed" ? "dashed" : "solid",
          arrow: tool === "line_plain" ? "none" : "end",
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

  function handlePointerDownNode(e: React.PointerEvent, node: DiagramNode) {
    if (readOnly || tool !== "select") return;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const px = (e.clientX - rect.left) / zoom;
    const py = (e.clientY - rect.top) / zoom;
    dragOffsetRef.current = { dx: px - node.x, dy: py - node.y };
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

  const selectedNode = nodes.find((n) => n.id === selectedNodeId) || null;
  const selectedEdge = edges.find((e) => e.id === selectedEdgeId) || null;

  function renderShapeVisual(n: DiagramNode) {
    const fill = n.fill || "#e0e7ff";
    const stroke = selectedNodeId === n.id ? "#4f46e5" : "#334155";
    const sw = selectedNodeId === n.id ? 2.5 : 1.5;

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
            <rect x={2} y={2} width={n.w - 4} height={n.h - 4} rx={4} fill={fill} stroke={stroke} strokeWidth={sw} />
          </svg>
        );
      case "erd_weak_entity":
        return (
          <svg width={n.w} height={n.h} className="overflow-visible">
            <rect x={2} y={2} width={n.w - 4} height={n.h - 4} rx={4} fill={fill} stroke={stroke} strokeWidth={sw} />
            <rect x={7} y={7} width={n.w - 14} height={n.h - 14} rx={2} fill="none" stroke={stroke} strokeWidth={1.2} />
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
            <rect x={2} y={2} width={n.w - 4} height={n.h - 4} rx={16} fill={fill} stroke={stroke} strokeWidth={sw} />
          </svg>
        );
      case "act_fork":
        return (
          <svg width={n.w} height={n.h}>
            <rect x={1} y={1} width={n.w - 2} height={n.h - 2} rx={3} fill="#0f172a" />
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
              rx={6}
              fill={fill}
              fillOpacity={0.55}
              stroke={stroke}
              strokeWidth={sw}
              strokeDasharray={n.shape === "uc_system" ? "6 4" : undefined}
            />
            <line x1={2} y1={28} x2={n.w - 2} y2={28} stroke={stroke} strokeWidth={1.2} />
          </svg>
        );
      case "uc_actor":
        return (
          <svg width={n.w} height={n.h}>
            <circle cx={n.w / 2} cy={16} r={11} fill="#ffffff" stroke={stroke} strokeWidth={2} />
            <line x1={n.w / 2} y1={27} x2={n.w / 2} y2={58} stroke={stroke} strokeWidth={2} />
            <line x1={n.w / 2 - 18} y1={38} x2={n.w / 2 + 18} y2={38} stroke={stroke} strokeWidth={2} />
            <line x1={n.w / 2} y1={58} x2={n.w / 2 - 16} y2={78} stroke={stroke} strokeWidth={2} />
            <line x1={n.w / 2} y1={58} x2={n.w / 2 + 16} y2={78} stroke={stroke} strokeWidth={2} />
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
    <div className={`flex flex-col bg-white rounded-xl border border-slate-200 overflow-hidden ${heightClass}`}>
      {/* TOP BAR: JENIS DIAGRAM + ALAT KONEKTOR + ZOOM */}
      <div className="bg-slate-900 text-white px-3 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0 text-xs">
        <div className="flex flex-wrap items-center gap-1">
          {(["flowchart", "activity", "usecase", "erd"] as DiagramKind[]).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => emit({ kind: k })}
              disabled={readOnly}
              className={`px-2.5 py-1 rounded-lg font-semibold transition cursor-pointer disabled:cursor-default ${
                kind === k
                  ? "bg-indigo-600 text-white"
                  : "bg-slate-800 text-slate-300 hover:bg-slate-700"
              }`}
            >
              {PALETTES[k].title}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {!readOnly && (
            <>
              <button
                type="button"
                onClick={() => {
                  setTool("select");
                  setConnectStartId(null);
                }}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg font-semibold cursor-pointer ${
                  tool === "select" ? "bg-indigo-600 text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                }`}
              >
                <MousePointer2 className="w-3.5 h-3.5" /> Pilih
              </button>
              <button
                type="button"
                onClick={() => {
                  setTool("arrow_solid");
                  setConnectStartId(null);
                }}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg font-semibold cursor-pointer ${
                  tool === "arrow_solid" ? "bg-emerald-600 text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                }`}
                title="Hubungkan dengan Panah (Flowchart / Activity / Use Case)"
              >
                <ArrowRight className="w-3.5 h-3.5" /> Panah
              </button>
              <button
                type="button"
                onClick={() => {
                  setTool("arrow_dashed");
                  setConnectStartId(null);
                }}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg font-semibold cursor-pointer ${
                  tool === "arrow_dashed" ? "bg-amber-600 text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                }`}
                title="Panah Putus-Putus (<<include>> / <<extend>>)"
              >
                <GitCommitHorizontal className="w-3.5 h-3.5" /> Putus²
              </button>
              <button
                type="button"
                onClick={() => {
                  setTool("line_plain");
                  setConnectStartId(null);
                }}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg font-semibold cursor-pointer ${
                  tool === "line_plain" ? "bg-cyan-600 text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                }`}
                title="Garis Relasi / Asosiasi (ERD / Use Case)"
              >
                <Minus className="w-3.5 h-3.5" /> Garis
              </button>
              <button
                type="button"
                onClick={() => {
                  setTool("delete");
                  setConnectStartId(null);
                }}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg font-semibold cursor-pointer ${
                  tool === "delete" ? "bg-red-600 text-white" : "bg-slate-800 text-red-300 hover:bg-slate-700"
                }`}
              >
                <Trash2 className="w-3.5 h-3.5" /> Hapus
              </button>
            </>
          )}

          <div className="flex items-center gap-1 pl-1 border-l border-slate-700">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.1).toFixed(2))))}
              className="p-1 rounded bg-slate-800 hover:bg-slate-700 cursor-pointer"
              title="Zoom Out"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="font-mono text-[11px] w-10 text-center">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.5, Number((z + 0.1).toFixed(2))))}
              className="p-1 rounded bg-slate-800 hover:bg-slate-700 cursor-pointer"
              title="Zoom In"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* PALETTE SHAPE */}
      {!readOnly && (
        <div className="bg-slate-50 border-b border-slate-200 px-3 py-2 flex flex-wrap items-center gap-1.5 shrink-0">
          <span className="text-[11px] font-bold text-slate-500 uppercase mr-1">
            Tambah {PALETTES[kind].title}:
          </span>
          {PALETTES[kind].items.map((item) => (
            <button
              key={item.shape}
              type="button"
              onClick={() => addShape(item)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 text-slate-700 text-xs font-medium shadow-2xs cursor-pointer"
            >
              <Plus className="w-3 h-3 text-indigo-600" />
              {item.label}
            </button>
          ))}
        </div>
      )}

      {/* AREA KANVAS + INSPECTOR PROPERTI */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <div
          ref={scrollRef}
          className="flex-1 overflow-auto bg-slate-100 relative"
          style={{
            backgroundImage: "radial-gradient(#cbd5e1 1px, transparent 1px)",
            backgroundSize: "18px 18px",
          }}
        >
          <div
            ref={canvasRef}
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setSelectedNodeId(null);
                setSelectedEdgeId(null);
              }
            }}
            style={{
              width: CANVAS_W * zoom,
              height: CANVAS_H * zoom,
              position: "relative",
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
              {/* SVG LAYER: KONEKTOR / GARIS */}
              <svg
                width={CANVAS_W}
                height={CANVAS_H}
                className="absolute inset-0 pointer-events-none"
              >
                <defs>
                  <marker
                    id="diag-arrow"
                    viewBox="0 0 10 10"
                    refX="9"
                    refY="5"
                    markerWidth="7"
                    markerHeight="7"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 1 L 10 5 L 0 9 z" fill="#334155" />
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
                    >
                      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth={14} />
                      <line
                        x1={x1}
                        y1={y1}
                        x2={x2}
                        y2={y2}
                        stroke={isSel ? "#4f46e5" : "#334155"}
                        strokeWidth={isSel ? 3 : 2}
                        strokeDasharray={edge.style === "dashed" ? "6 4" : undefined}
                        markerEnd={edge.arrow === "end" || edge.arrow === "both" ? "url(#diag-arrow)" : undefined}
                      />
                      {edge.label && (
                        <g>
                          <rect
                            x={mx - Math.max(24, edge.label.length * 4)}
                            y={my - 11}
                            width={Math.max(48, edge.label.length * 8)}
                            height={20}
                            rx={4}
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

              {/* LAYER SHAPES */}
              {nodes.map((node) => {
                const isContainer =
                  node.shape === "act_swimlane" || node.shape === "uc_system";
                const isActor = node.shape === "uc_actor";
                const isConnectStart = connectStartId === node.id;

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
                    style={{
                      position: "absolute",
                      left: node.x,
                      top: node.y,
                      width: node.w,
                      height: node.h,
                      touchAction: "none",
                      zIndex: isContainer ? 1 : 5,
                    }}
                    className={`select-none ${
                      readOnly
                        ? "cursor-default"
                        : tool === "select"
                        ? "cursor-grab active:cursor-grabbing"
                        : "cursor-pointer"
                    } ${isConnectStart ? "ring-2 ring-emerald-500 rounded-lg" : ""}`}
                  >
                    {renderShapeVisual(node)}
                    {node.shape !== "act_initial" &&
                      node.shape !== "act_final" &&
                      node.shape !== "act_fork" && (
                        <div
                          className={`absolute inset-0 flex px-2 text-center pointer-events-none ${
                            isContainer
                              ? "items-start justify-center pt-1.5"
                              : isActor
                              ? "items-end justify-center pb-0.5"
                              : "items-center justify-center"
                          }`}
                        >
                          <span
                            className={`text-[11px] font-bold text-slate-900 leading-tight break-words ${
                              node.shape === "erd_key_attribute" ? "underline" : ""
                            }`}
                          >
                            {node.label}
                          </span>
                        </div>
                      )}
                  </div>
                );
              })}

              {nodes.length === 0 && (
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  <div className="bg-white/90 border border-slate-200 rounded-2xl px-6 py-4 text-center shadow-xs max-w-md">
                    <p className="text-sm font-bold text-slate-700">
                      Kanvas Diagram ({PALETTES[kind].title})
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      {readOnly
                        ? "Mahasiswa belum menambahkan elemen diagram."
                        : "Klik tombol simbol di atas untuk menambahkan elemen, geser untuk menata posisi, lalu hubungkan dengan Panah / Garis."}
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* PANEL PROPERTI KANAN (EDIT LABEL / UKURAN / KARDINALITAS) */}
        {!readOnly && (selectedNode || selectedEdge) && (
          <div className="w-56 bg-white border-l border-slate-200 p-3 space-y-3 overflow-y-auto shrink-0 text-xs">
            {selectedNode && (
              <>
                <p className="font-bold text-slate-800 border-b border-slate-100 pb-1.5">
                  Properti Elemen
                </p>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Teks / Label
                  </label>
                  <input
                    type="text"
                    value={selectedNode.label}
                    onChange={(e) =>
                      emit({
                        nodes: nodes.map((n) =>
                          n.id === selectedNode.id ? { ...n, label: e.target.value } : n
                        ),
                      })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">Lebar</label>
                    <input
                      type="number"
                      min={24}
                      max={600}
                      value={selectedNode.w}
                      onChange={(e) =>
                        emit({
                          nodes: nodes.map((n) =>
                            n.id === selectedNode.id
                              ? { ...n, w: Math.max(24, Number(e.target.value) || n.w) }
                              : n
                          ),
                        })
                      }
                      className="w-full px-2 py-1 rounded-lg border border-slate-300 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">Tinggi</label>
                    <input
                      type="number"
                      min={10}
                      max={600}
                      value={selectedNode.h}
                      onChange={(e) =>
                        emit({
                          nodes: nodes.map((n) =>
                            n.id === selectedNode.id
                              ? { ...n, h: Math.max(10, Number(e.target.value) || n.h) }
                              : n
                          ),
                        })
                      }
                      className="w-full px-2 py-1 rounded-lg border border-slate-300 text-xs"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">Warna</label>
                  <div className="flex flex-wrap gap-1.5">
                    {["#dbeafe", "#dcfce7", "#fef3c7", "#f3e8ff", "#fee2e2", "#f8fafc"].map(
                      (c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() =>
                            emit({
                              nodes: nodes.map((n) =>
                                n.id === selectedNode.id ? { ...n, fill: c } : n
                              ),
                            })
                          }
                          style={{ backgroundColor: c }}
                          className={`w-6 h-6 rounded-md border cursor-pointer ${
                            selectedNode.fill === c ? "border-indigo-600 ring-2 ring-indigo-300" : "border-slate-300"
                          }`}
                        />
                      )
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    emit({
                      nodes: nodes.filter((n) => n.id !== selectedNode.id),
                      edges: edges.filter(
                        (e) => e.sourceId !== selectedNode.id && e.targetId !== selectedNode.id
                      ),
                    });
                    setSelectedNodeId(null);
                  }}
                  className="w-full py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 font-semibold cursor-pointer"
                >
                  Hapus Elemen
                </button>
              </>
            )}

            {selectedEdge && (
              <>
                <p className="font-bold text-slate-800 border-b border-slate-100 pb-1.5">
                  Properti Garis / Relasi
                </p>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Label / Kardinalitas
                  </label>
                  <input
                    type="text"
                    value={selectedEdge.label || ""}
                    onChange={(e) =>
                      emit({
                        edges: edges.map((ed) =>
                          ed.id === selectedEdge.id ? { ...ed, label: e.target.value } : ed
                        ),
                      })
                    }
                    placeholder="Contoh: Ya / 1..N / <<include>>"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                  />
                </div>
                <div className="flex flex-wrap gap-1">
                  {["Ya", "Tidak", "1", "N", "1..*", "<<include>>", "<<extend>>"].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() =>
                        emit({
                          edges: edges.map((ed) =>
                            ed.id === selectedEdge.id ? { ...ed, label: preset } : ed
                          ),
                        })
                      }
                      className="px-2 py-0.5 rounded bg-slate-100 hover:bg-indigo-100 text-[10px] font-mono cursor-pointer"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    emit({ edges: edges.filter((ed) => ed.id !== selectedEdge.id) });
                    setSelectedEdgeId(null);
                  }}
                  className="w-full py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 font-semibold cursor-pointer"
                >
                  Hapus Garis
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
