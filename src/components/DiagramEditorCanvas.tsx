"use client";

import { useEffect, useRef, useState } from "react";
import type {
  DiagramAnchor,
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

// Kumpulan simbol penting ala Draw.io (termasuk Text)
const SYMBOLS: SymbolItem[] = [
  { shape: "fc_process", title: "Kotak / Proses / Entity", defaultText: "Teks", w: 132, h: 52, fill: "#ffffff" },
  { shape: "act_action", title: "Kotak Membulat / Action", defaultText: "Aktivitas", w: 136, h: 50, fill: "#ffffff" },
  { shape: "text_label", title: "Text (Tambahkan Teks Bebas)", defaultText: "Teks Baru", w: 110, h: 32, fill: "transparent" },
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

const CANVAS_W = 1800;
const CANVAS_H = 1100;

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

function getAnchorPoint(node: DiagramNode, anchor: DiagramAnchor): { x: number; y: number } {
  switch (anchor) {
    case "top":
      return { x: node.x + node.w / 2, y: node.y };
    case "bottom":
      return { x: node.x + node.w / 2, y: node.y + node.h };
    case "left":
      return { x: node.x, y: node.y + node.h / 2 };
    case "right":
      return { x: node.x + node.w, y: node.y + node.h / 2 };
  }
}

function pickDefaultAnchors(
  s: DiagramNode,
  t: DiagramNode
): { sa: DiagramAnchor; ta: DiagramAnchor } {
  const scx = s.x + s.w / 2;
  const scy = s.y + s.h / 2;
  const tcx = t.x + t.w / 2;
  const tcy = t.y + t.h / 2;
  const dx = tcx - scx;
  const dy = tcy - scy;
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? { sa: "right", ta: "left" } : { sa: "left", ta: "right" };
  }
  return dy >= 0 ? { sa: "bottom", ta: "top" } : { sa: "top", ta: "bottom" };
}

function findNearestAnchor(node: DiagramNode, px: number, py: number): DiagramAnchor {
  const anchors: DiagramAnchor[] = ["top", "right", "bottom", "left"];
  let best: DiagramAnchor = "right";
  let bestDist = Infinity;
  for (const a of anchors) {
    const pt = getAnchorPoint(node, a);
    const d = Math.hypot(px - pt.x, py - pt.y);
    if (d < bestDist) {
      bestDist = d;
      best = a;
    }
  }
  return best;
}

/**
 * Menghitung polyline path panah (Orthogonal 90° siku ala Draw.io atau Straight)
 * beserta koordinat handle tengah yang bisa digeser.
 */
function buildEdgeGeometry(s: DiagramNode, t: DiagramNode, edge: DiagramEdge) {
  const def = pickDefaultAnchors(s, t);
  const sa = edge.sourceAnchor || def.sa;
  const ta = edge.targetAnchor || def.ta;
  const p1 = getAnchorPoint(s, sa);
  const p2 = getAnchorPoint(t, ta);
  const routing = edge.routing || "orthogonal";

  if (routing === "straight") {
    const mx = (p1.x + p2.x) / 2;
    const my = (p1.y + p2.y) / 2;
    return {
      points: [p1, p2],
      pathD: `M ${p1.x} ${p1.y} L ${p2.x} ${p2.y}`,
      midHandle: { x: mx, y: my, axis: "none" as const },
      p1,
      p2,
      sa,
      ta,
    };
  }

  const offset = edge.bendOffset || 0;
  const isSourceHoriz = sa === "left" || sa === "right";
  const isTargetHoriz = ta === "left" || ta === "right";

  let pts: { x: number; y: number }[];
  let midHandle: { x: number; y: number; axis: "x" | "y" };

  if (isSourceHoriz && isTargetHoriz) {
    // Keluar horizontal -> belok vertikal di midX -> masuk horizontal
    const midX = (p1.x + p2.x) / 2 + offset;
    pts = [p1, { x: midX, y: p1.y }, { x: midX, y: p2.y }, p2];
    midHandle = { x: midX, y: (p1.y + p2.y) / 2, axis: "x" };
  } else if (!isSourceHoriz && !isTargetHoriz) {
    // Keluar vertikal -> belok horizontal di midY -> masuk vertikal (persis seperti contoh gambar!)
    const midY = (p1.y + p2.y) / 2 + offset;
    pts = [p1, { x: p1.x, y: midY }, { x: p2.x, y: midY }, p2];
    midHandle = { x: (p1.x + p2.x) / 2, y: midY, axis: "y" };
  } else if (isSourceHoriz && !isTargetHoriz) {
    // L-shape / Z-shape: keluar horizontal lalu vertikal
    const cornerX = p2.x + offset;
    pts =
      offset === 0
        ? [p1, { x: p2.x, y: p1.y }, p2]
        : [p1, { x: cornerX, y: p1.y }, { x: cornerX, y: p2.y }, p2];
    midHandle = { x: cornerX, y: (p1.y + p2.y) / 2, axis: "x" };
  } else {
    // Keluar vertikal lalu horizontal
    const cornerY = p2.y + offset;
    pts =
      offset === 0
        ? [p1, { x: p1.x, y: p2.y }, p2]
        : [p1, { x: p1.x, y: cornerY }, { x: p2.x, y: cornerY }, p2];
    midHandle = { x: (p1.x + p2.x) / 2, y: cornerY, axis: "y" };
  }

  const pathD = pts
    .map((p, idx) => `${idx === 0 ? "M" : "L"} ${Math.round(p.x)} ${Math.round(p.y)}`)
    .join(" ");

  return { points: pts, pathD, midHandle, p1, p2, sa, ta };
}

export default function DiagramEditorCanvas({
  value,
  onChange,
  readOnly = false,
  heightClass = "h-[580px]",
}: Props) {
  const [tool, setTool] = useState<Tool>("select");
  const [zoom, setZoom] = useState<number>(1);
  const [leftCollapsed, setLeftCollapsed] = useState<boolean>(false);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [connectStartId, setConnectStartId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);

  // Dragging handle panah (midpoint bend atau anchor endpoint hijau)
  const [draggingEdgeHandle, setDraggingEdgeHandle] = useState<{
    edgeId: string;
    kind: "mid" | "source" | "target";
    axis?: "x" | "y";
    startClient: number;
    startOffset: number;
  } | null>(null);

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

  function deleteSelected() {
    if (readOnly) return;
    if (selectedNodeId) {
      emit({
        nodes: nodes.filter((n) => n.id !== selectedNodeId),
        edges: edges.filter(
          (e) => e.sourceId !== selectedNodeId && e.targetId !== selectedNodeId
        ),
      });
      setSelectedNodeId(null);
      return true;
    }
    if (selectedEdgeId) {
      emit({
        edges: edges.filter((e) => e.id !== selectedEdgeId),
      });
      setSelectedEdgeId(null);
      return true;
    }
    return false;
  }

  // Shortcut keyboard Delete / Backspace untuk menghapus simbol atau panah yang dipilih
  useEffect(() => {
    if (readOnly) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (editingNodeId || editingEdgeId) return;
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea") return;
      if (e.key === "Delete" || e.key === "Backspace") {
        if (selectedNodeId || selectedEdgeId) {
          e.preventDefault();
          deleteSelected();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readOnly, selectedNodeId, selectedEdgeId, editingNodeId, editingEdgeId, nodes, edges]);

  function addShapeAt(item: SymbolItem, dropX?: number, dropY?: number) {
    if (readOnly) return;
    const sc = scrollRef.current;
    const fallbackX = sc ? (sc.scrollLeft + 140) / zoom : 140;
    const fallbackY = sc ? (sc.scrollTop + 90) / zoom : 90;

    const rawX = dropX !== undefined ? dropX - item.w / 2 : fallbackX + ((nodes.length * 36) % 260);
    const rawY = dropY !== undefined ? dropY - item.h / 2 : fallbackY + ((nodes.length * 32) % 200);

    const id = `dn_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const newNode: DiagramNode = {
      id,
      shape: item.shape,
      label: item.defaultText,
      x: Math.max(8, Math.min(CANVAS_W - item.w - 8, Math.round(rawX))),
      y: Math.max(8, Math.min(CANVAS_H - item.h - 8, Math.round(rawY))),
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

  function handleCanvasDrop(e: React.DragEvent) {
    e.preventDefault();
    if (readOnly) return;
    const shapeKey = e.dataTransfer.getData("application/x-diagram-shape") as DiagramShapeType;
    if (!shapeKey) return;
    const item = SYMBOLS.find((s) => s.shape === shapeKey);
    if (!item) return;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const dropX = (e.clientX - rect.left) / zoom;
    const dropY = (e.clientY - rect.top) / zoom;
    addShapeAt(item, dropX, dropY);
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
        const sNode = nodes.find((n) => n.id === connectStartId);
        const anchors = sNode ? pickDefaultAnchors(sNode, node) : { sa: "right" as const, ta: "left" as const };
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
          routing: "orthogonal",
          sourceAnchor: anchors.sa,
          targetAnchor: anchors.ta,
          bendOffset: 0,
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

  // Dragging untuk menyesuaikan handle tengah panah (biru) & titik jangkar panah (hijau)
  function handleCanvasPointerMove(e: React.PointerEvent) {
    if (!draggingEdgeHandle || readOnly) return;
    const ed = edges.find((x) => x.id === draggingEdgeHandle.edgeId);
    if (!ed) return;

    if (draggingEdgeHandle.kind === "mid" && draggingEdgeHandle.axis) {
      const curr = draggingEdgeHandle.axis === "x" ? e.clientX : e.clientY;
      const delta = Math.round((curr - draggingEdgeHandle.startClient) / zoom);
      emit({
        edges: edges.map((x) =>
          x.id === ed.id ? { ...x, bendOffset: draggingEdgeHandle.startOffset + delta } : x
        ),
      });
    } else if (draggingEdgeHandle.kind === "source" || draggingEdgeHandle.kind === "target") {
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return;
      const px = (e.clientX - rect.left) / zoom;
      const py = (e.clientY - rect.top) / zoom;
      const hostNode = nodes.find(
        (n) => n.id === (draggingEdgeHandle.kind === "source" ? ed.sourceId : ed.targetId)
      );
      if (!hostNode) return;
      const nearest = findNearestAnchor(hostNode, px, py);
      emit({
        edges: edges.map((x) =>
          x.id === ed.id
            ? draggingEdgeHandle.kind === "source"
              ? { ...x, sourceAnchor: nearest, bendOffset: 0 }
              : { ...x, targetAnchor: nearest, bendOffset: 0 }
            : x
        ),
      });
    }
  }

  function handleCanvasPointerUp() {
    if (draggingEdgeHandle) setDraggingEdgeHandle(null);
  }

  function renderPaletteIcon(shape: DiagramShapeType) {
    const s = "#334155";
    switch (shape) {
      case "text_label":
        return (
          <span className="text-[11px] font-bold text-slate-700 tracking-tight">Text</span>
        );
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
    const isSel = selectedNodeId === n.id;
    const stroke = isSel ? "#2563eb" : "#1e293b";
    const sw = isSel ? 2.2 : 1.5;

    switch (n.shape) {
      case "text_label":
        return (
          <svg width={n.w} height={n.h} className="overflow-visible">
            {isSel && (
              <rect
                x={1}
                y={1}
                width={n.w - 2}
                height={n.h - 2}
                rx={3}
                fill="rgba(59,130,246,0.06)"
                stroke="#2563eb"
                strokeWidth={1.2}
                strokeDasharray="4 3"
              />
            )}
          </svg>
        );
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

  const selectedEdgeObj = edges.find((e) => e.id === selectedEdgeId) || null;
  const selectedEdgeGeom = (() => {
    if (!selectedEdgeObj) return null;
    const s = nodes.find((n) => n.id === selectedEdgeObj.sourceId);
    const t = nodes.find((n) => n.id === selectedEdgeObj.targetId);
    if (!s || !t) return null;
    return buildEdgeGeometry(s, t, selectedEdgeObj);
  })();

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
                  // Jika ada simbol atau panah yang sedang dipilih -> langsung hapus!
                  if (deleteSelected()) {
                    setTool("select");
                  } else {
                    setTool(tool === "delete" ? "select" : "delete");
                    setConnectStartId(null);
                  }
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-medium cursor-pointer ${
                  selectedNodeId || selectedEdgeId
                    ? "bg-red-600 hover:bg-red-700 text-white"
                    : tool === "delete"
                    ? "bg-red-50 text-red-700 border border-red-200"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
                title="Hapus simbol/panah yang dipilih (atau tekan tombol Delete)"
              >
                <Trash2 className="w-3.5 h-3.5" /> Hapus
              </button>
              <span className="hidden md:inline text-[11px] text-slate-400 pl-2">
                Drag simbol ke kanvas · Double-klik simbol/panah untuk edit teks · Geser titik biru/hijau pada panah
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

      {/* BODY: SIDEBAR SIMBOL DI KIRI (DRAG & DROP + BISA DI-MINIMIZE) + KANVAS GRID PUTIH */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {!readOnly && !leftCollapsed && (
          <aside className="w-48 bg-[#f8f9fa] border-r border-slate-200 overflow-y-auto shrink-0 p-2.5 space-y-3 select-none">
            <div>
              <p className="text-[11px] font-bold text-slate-600 mb-2 px-1">Umum</p>
              <div className="grid grid-cols-4 gap-1">
                {SYMBOLS.map((item) => (
                  <button
                    key={item.shape}
                    type="button"
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData("application/x-diagram-shape", item.shape);
                      e.dataTransfer.effectAllowed = "copy";
                    }}
                    onClick={() => addShapeAt(item)}
                    title={`${item.title} (Klik atau Drag & Drop ke kanvas)`}
                    className="h-10 rounded-lg bg-white hover:bg-blue-50 border border-transparent hover:border-blue-300 flex items-center justify-center cursor-grab active:cursor-grabbing transition"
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
                  title="Panah Siku 90° (Klik 2 simbol)"
                  className={`h-10 rounded-lg flex items-center justify-center cursor-pointer border transition ${
                    tool === "arrow_solid"
                      ? "bg-blue-100 border-blue-400"
                      : "bg-white border-transparent hover:bg-blue-50 hover:border-blue-300"
                  }`}
                >
                  <svg viewBox="0 0 32 20" className="w-6 h-5">
                    <path d="M 4 16 L 16 16 L 16 4 L 26 4" fill="none" stroke="#334155" strokeWidth="1.6" />
                    <polygon points="28,4 22,1.5 22,6.5" fill="#334155" />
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
                  title="Garis Lurus / Siku (ERD / Struktur Organisasi)"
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
          className="flex-1 overflow-auto bg-[#eceff1] p-3 relative"
        >
          <div
            ref={canvasRef}
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = "copy";
            }}
            onDrop={handleCanvasDrop}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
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
              {/* SVG LAYER: PANAH ORTHOGONAL 90° & HANDLE PENYESUAIAN */}
              <svg
                width={CANVAS_W}
                height={CANVAS_H}
                className="absolute inset-0 pointer-events-none"
                style={{ zIndex: 12 }}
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
                  const geom = buildEdgeGeometry(s, t, edge);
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
                      <path d={geom.pathD} fill="none" stroke="transparent" strokeWidth={16} />
                      <path
                        d={geom.pathD}
                        fill="none"
                        stroke={isSel ? "#0284c7" : "#1e293b"}
                        strokeWidth={isSel ? 2.4 : 1.6}
                        strokeDasharray={
                          edge.style === "dashed"
                            ? "6 4"
                            : isSel
                            ? "5 3"
                            : undefined
                        }
                        markerEnd={
                          edge.arrow === "end" || edge.arrow === "both"
                            ? "url(#dio-arrow-end)"
                            : undefined
                        }
                        markerStart={
                          edge.arrow === "both" ? "url(#dio-arrow-start)" : undefined
                        }
                      />

                      {/* HANDLE PENYESUAIAN PANAH ALA DRAW.IO (TITIK BIRU TENGAH & TITIK HIJAU JANGKAR) */}
                      {isSel && !readOnly && (
                        <>
                          {/* Handle biru tengah untuk menggeser siku panah */}
                          {geom.midHandle.axis !== "none" && (
                            <circle
                              cx={geom.midHandle.x}
                              cy={geom.midHandle.y}
                              r={6}
                              fill="#7dd3fc"
                              stroke="#0284c7"
                              strokeWidth={1.5}
                              className={
                                geom.midHandle.axis === "x"
                                  ? "cursor-ew-resize"
                                  : "cursor-ns-resize"
                              }
                              onPointerDown={(ev) => {
                                ev.stopPropagation();
                                setDraggingEdgeHandle({
                                  edgeId: edge.id,
                                  kind: "mid",
                                  axis: geom.midHandle.axis === "x" ? "x" : "y",
                                  startClient:
                                    geom.midHandle.axis === "x" ? ev.clientX : ev.clientY,
                                  startOffset: edge.bendOffset || 0,
                                });
                              }}
                            />
                          )}

                          {/* Handle hijau jangkar sumber (geser ke sisi atas/bawah/kiri/kanan simbol) */}
                          <g
                            className="cursor-move"
                            onPointerDown={(ev) => {
                              ev.stopPropagation();
                              setDraggingEdgeHandle({
                                edgeId: edge.id,
                                kind: "source",
                                startClient: ev.clientX,
                                startOffset: 0,
                              });
                            }}
                          >
                            <circle cx={geom.p1.x} cy={geom.p1.y} r={7} fill="#16a34a" stroke="#ffffff" strokeWidth={1.5} />
                            <path
                              d={`M ${geom.p1.x - 3} ${geom.p1.y - 3} L ${geom.p1.x + 3} ${geom.p1.y + 3} M ${geom.p1.x + 3} ${geom.p1.y - 3} L ${geom.p1.x - 3} ${geom.p1.y + 3}`}
                              stroke="#ffffff"
                              strokeWidth={1.5}
                            />
                          </g>

                          {/* Handle hijau jangkar tujuan */}
                          <g
                            className="cursor-move"
                            onPointerDown={(ev) => {
                              ev.stopPropagation();
                              setDraggingEdgeHandle({
                                edgeId: edge.id,
                                kind: "target",
                                startClient: ev.clientX,
                                startOffset: 0,
                              });
                            }}
                          >
                            <circle cx={geom.p2.x} cy={geom.p2.y} r={7} fill="#16a34a" stroke="#ffffff" strokeWidth={1.5} />
                            <path
                              d={`M ${geom.p2.x - 3} ${geom.p2.y - 3} L ${geom.p2.x + 3} ${geom.p2.y + 3} M ${geom.p2.x + 3} ${geom.p2.y - 3} L ${geom.p2.x - 3} ${geom.p2.y + 3}`}
                              stroke="#ffffff"
                              strokeWidth={1.5}
                            />
                          </g>
                        </>
                      )}

                      {edge.label && editingEdgeId !== edge.id && (
                        <g>
                          <rect
                            x={geom.midHandle.x - Math.max(22, edge.label.length * 4)}
                            y={geom.midHandle.y - 11}
                            width={Math.max(44, edge.label.length * 8)}
                            height={20}
                            rx={3}
                            fill="#ffffff"
                            stroke="#cbd5e1"
                          />
                          <text
                            x={geom.midHandle.x}
                            y={geom.midHandle.y + 3}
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

              {/* MINI TOOLBAR FLOATING SAAT PANAH DIPILIH (UBAH PUTUS-PUTUS / SIKU-LURUS / ARAH PANAH) */}
              {selectedEdgeObj && selectedEdgeGeom && !readOnly && !editingEdgeId && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  style={{
                    position: "absolute",
                    left: Math.max(12, selectedEdgeGeom.midHandle.x - 85),
                    top: Math.max(12, selectedEdgeGeom.midHandle.y - 46),
                    zIndex: 35,
                  }}
                  className="flex items-center gap-1 bg-white border border-slate-200 rounded-xl shadow-lg px-2 py-1 text-[11px] font-semibold text-slate-700"
                >
                  <button
                    type="button"
                    onClick={() =>
                      emit({
                        edges: edges.map((e) =>
                          e.id === selectedEdgeObj.id
                            ? { ...e, style: e.style === "dashed" ? "solid" : "dashed" }
                            : e
                        ),
                      })
                    }
                    className="px-2 py-1 rounded-lg hover:bg-slate-100 cursor-pointer"
                    title="Ubah Garis Solid / Putus-Putus"
                  >
                    {selectedEdgeObj.style === "dashed" ? "Solid" : "Putus²"}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      emit({
                        edges: edges.map((e) =>
                          e.id === selectedEdgeObj.id
                            ? {
                                ...e,
                                routing:
                                  (e.routing || "orthogonal") === "orthogonal"
                                    ? "straight"
                                    : "orthogonal",
                              }
                            : e
                        ),
                      })
                    }
                    className="px-2 py-1 rounded-lg hover:bg-slate-100 cursor-pointer"
                    title="Ubah Siku 90° / Lurus"
                  >
                    {(selectedEdgeObj.routing || "orthogonal") === "orthogonal"
                      ? "Lurus"
                      : "Siku 90°"}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      emit({
                        edges: edges.map((e) =>
                          e.id === selectedEdgeObj.id
                            ? {
                                ...e,
                                arrow:
                                  e.arrow === "end"
                                    ? "both"
                                    : e.arrow === "both"
                                    ? "none"
                                    : "end",
                              }
                            : e
                        ),
                      })
                    }
                    className="px-2 py-1 rounded-lg hover:bg-slate-100 cursor-pointer"
                    title="Ubah Arah Panah"
                  >
                    {selectedEdgeObj.arrow === "end"
                      ? "→"
                      : selectedEdgeObj.arrow === "both"
                      ? "↔"
                      : "—"}
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteSelected()}
                    className="p-1 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                    title="Hapus Panah"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* INPUT INLINE EDIT TEKS PANAH SAAT DOUBLE KLIK */}
              {editingEdgeId &&
                (() => {
                  const ed = edges.find((e) => e.id === editingEdgeId);
                  if (!ed) return null;
                  const s = nodes.find((n) => n.id === ed.sourceId);
                  const t = nodes.find((n) => n.id === ed.targetId);
                  if (!s || !t) return null;
                  const geom = buildEdgeGeometry(s, t, ed);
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
                        left: geom.midHandle.x - 60,
                        top: geom.midHandle.y - 13,
                        width: 120,
                        zIndex: 40,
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
