"use client";

import { useState, useRef } from "react";
import {
  createDefaultRouterInterfaces,
  isValidIpv4,
  requestDhcpLease,
  simulatePing,
  validateCableConnection,
} from "@/lib/networkSim";
import type { NetDeviceType, NetLink, NetNode, NetworkTopology } from "@/types/database";
import {
  Monitor,
  Laptop,
  Smartphone,
  Server,
  Network,
  Router as RouterIcon,
  Wifi,
  Cable,
  MousePointer2,
  Trash2,
  Mail,
  Terminal,
  Sliders,
  X,
  Plus,
  Maximize2,
  Minimize2,
} from "lucide-react";

interface Props {
  value: NetworkTopology;
  onChange?: (next: NetworkTopology) => void;
  readOnly?: boolean;
  heightClass?: string;
}

export const EMPTY_TOPOLOGY: NetworkTopology = {
  nodes: [],
  links: [],
  cliHistory: {},
  cliCommands: {},
};

export function parseTopologyJson(raw?: string | null): NetworkTopology {
  if (!raw) return EMPTY_TOPOLOGY;
  try {
    const p = JSON.parse(raw);
    if (p && Array.isArray(p.nodes) && Array.isArray(p.links)) {
      return {
        nodes: p.nodes,
        links: p.links,
        cliHistory: p.cliHistory || {},
        cliCommands: p.cliCommands || {},
      };
    }
  } catch {
    // ignore
  }
  return EMPTY_TOPOLOGY;
}

/**
 * Simulator Jaringan Cisco ringkas yang dapat disematkan langsung di dalam soal Quiz
 * maupun ditampilkan read-only di halaman penilaian Dosen.
 */
export default function EmbeddedCiscoSim({
  value,
  onChange,
  readOnly = false,
  heightClass = "h-[480px]",
}: Props) {
  const [tool, setTool] = useState<
    "select" | "cable_straight" | "cable_cross" | "cable_wireless" | "pdu" | "delete"
  >("select");
  const [configNodeId, setConfigNodeId] = useState<string | null>(null);
  const [inspectorTab, setInspectorTab] = useState<"gui" | "cli">("gui");
  const [cableStartId, setCableStartId] = useState<string | null>(null);
  const [pduStartId, setPduStartId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [cliInput, setCliInput] = useState("");
  const [ciscoMode, setCiscoMode] = useState<
    Record<string, { mode: "user" | "priv" | "config" | "config-if"; iface: string | null }>
  >({});
  const [toast, setToast] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [showCliModal, setShowCliModal] = useState<boolean>(false);
  const [pingLogs, setPingLogs] = useState<
    { time: string; source: string; target: string; success: boolean; reason: string }[]
  >([]);

  const canvasRef = useRef<HTMLDivElement | null>(null);
  const dragOff = useRef({ dx: 0, dy: 0 });

  const nodes = value.nodes || [];
  const links = value.links || [];
  const cliHistory = value.cliHistory || {};
  const cliCommands = value.cliCommands || {};

  function emit(next: Partial<NetworkTopology>) {
    if (readOnly || !onChange) return;
    onChange({
      nodes: next.nodes ?? nodes,
      links: next.links ?? links,
      cliHistory: next.cliHistory ?? cliHistory,
      cliCommands: next.cliCommands ?? cliCommands,
    });
  }

  function addDevice(type: NetDeviceType) {
    if (readOnly) return;
    const count = nodes.filter((n) => n.type === type).length + 1;
    const labelMap: Record<NetDeviceType, string> = {
      pc: "PC",
      laptop: "Laptop",
      phone: "Ponsel",
      server: "Server",
      switch: "Switch",
      router: "Router",
      ap: "AP",
    };
    const newNode: NetNode = {
      id: `${type}_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      type,
      label: `${labelMap[type]}${count}`,
      x: 110 + ((nodes.length * 70) % 420),
      y: 90 + ((nodes.length * 55) % 240),
      ipMode: "static",
      ip: "",
      mask: "255.255.255.0",
      gateway: "",
      interfaces: type === "router" ? createDefaultRouterInterfaces() : undefined,
    };
    emit({ nodes: [...nodes, newNode] });
    setTool("select");
  }

  function handleNodeClick(node: NetNode) {
    if (tool === "delete" && !readOnly) {
      emit({
        nodes: nodes.filter((n) => n.id !== node.id),
        links: links.filter((l) => l.sourceId !== node.id && l.targetId !== node.id),
      });
      if (configNodeId === node.id) setConfigNodeId(null);
      return;
    }

    if (tool.startsWith("cable_") && !readOnly) {
      if (!cableStartId) {
        setCableStartId(node.id);
      } else if (cableStartId === node.id) {
        setCableStartId(null);
      } else {
        const startNode = nodes.find((n) => n.id === cableStartId);
        const cableType: NetLink["cableType"] =
          tool === "cable_straight"
            ? "straight"
            : tool === "cable_cross"
            ? "crossover"
            : "wireless";
        const check = startNode
          ? validateCableConnection(startNode.type, node.type, cableType)
          : { valid: true, reason: "" };
        emit({
          links: [
            ...links,
            { id: `lk_${Date.now()}`, sourceId: cableStartId, targetId: node.id, cableType },
          ],
        });
        setToast(check.valid ? `✅ ${check.reason}` : `⚠️ ${check.reason}`);
        setTimeout(() => setToast(null), 3500);
        setCableStartId(null);
      }
      return;
    }

    if (tool === "pdu") {
      if (!pduStartId) {
        setPduStartId(node.id);
        setToast(`📡 Sumber Ping: ${node.label} — klik perangkat tujuan untuk menguji koneksi.`);
      } else if (pduStartId === node.id) {
        setPduStartId(null);
        setToast(null);
      } else {
        const srcNode = nodes.find((n) => n.id === pduStartId);
        const tgtIp =
          node.type === "router"
            ? (node.interfaces || []).find((i) => i.up && isValidIpv4(i.ip))?.ip || ""
            : node.ip;
        const res = simulatePing({ nodes, links }, pduStartId, tgtIp);
        setPingLogs((prev) => [
          {
            time: new Date().toLocaleTimeString("id-ID"),
            source: srcNode?.label || "Sumber",
            target: `${node.label}${tgtIp ? ` (${tgtIp})` : ""}`,
            success: res.success,
            reason: res.reason,
          },
          ...prev,
        ]);
        setToast(
          res.success
            ? `✅ Ping ${srcNode?.label} → ${node.label} berhasil: ${res.reason}`
            : `❌ Ping ${srcNode?.label} → ${node.label} gagal: ${res.reason}`
        );
        setTimeout(() => setToast(null), 5000);
        setPduStartId(null);
      }
    }
  }

  const configNode = nodes.find((n) => n.id === configNodeId) || null;

  function handleAddRouterSlot() {
    if (!configNode || configNode.type !== "router" || readOnly) return;
    const current = configNode.interfaces || createDefaultRouterInterfaces();
    if (current.length >= 8) {
      alert("Maksimal 8 slot FastEthernet pada 1 Router.");
      return;
    }
    const nextName = `fa0/${current.length}`;
    const updated = [...current, { name: nextName, ip: "", mask: "255.255.255.0", up: false }];
    emit({
      nodes: nodes.map((n) => (n.id === configNode.id ? { ...n, interfaces: updated } : n)),
    });
  }

  function handleRemoveLastRouterSlot() {
    if (!configNode || configNode.type !== "router" || readOnly) return;
    const current = configNode.interfaces || createDefaultRouterInterfaces();
    if (current.length <= 2) return;
    const updated = current.slice(0, -1);
    emit({
      nodes: nodes.map((n) => (n.id === configNode.id ? { ...n, interfaces: updated } : n)),
    });
  }

  function handleCliSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!configNode || !cliInput.trim()) return;
    const raw = cliInput.trim();
    const parts = raw.split(/\s+/);
    const cmd = parts[0].toLowerCase();
    const lower = raw.toLowerCase();
    setCliInput("");

    const st = ciscoMode[configNode.id] || { mode: "user", iface: null };
    const prompt =
      configNode.type !== "router"
        ? `${configNode.label}>`
        : st.mode === "user"
        ? `${configNode.label}>`
        : st.mode === "priv"
        ? `${configNode.label}#`
        : st.mode === "config"
        ? `${configNode.label}(config)#`
        : `${configNode.label}(config-if)#`;

    const append = (lines: string[], nextNodes?: NetNode[]) => {
      emit({
        nodes: nextNodes ?? nodes,
        cliHistory: {
          ...cliHistory,
          [configNode.id]: [...(cliHistory[configNode.id] || []), `${prompt} ${raw}`, ...lines],
        },
        cliCommands: {
          ...cliCommands,
          [configNode.id]: [...(cliCommands[configNode.id] || []), raw],
        },
      });
    };

    if (configNode.type !== "router") {
      if (cmd === "ping" && parts[1]) {
        const res = simulatePing({ nodes, links }, configNode.id, parts[1]);
        append(res.lines);
        return;
      }
      if (cmd === "ipconfig") {
        append([
          `IPv4 Address : ${configNode.ip || "-"}`,
          `Subnet Mask  : ${configNode.mask || "-"}`,
          `Gateway      : ${configNode.gateway || "-"}`,
        ]);
        return;
      }
      append([`'${raw}' not recognized.`]);
      return;
    }

    if (st.mode === "user" && (cmd === "enable" || cmd === "en")) {
      setCiscoMode((p) => ({ ...p, [configNode.id]: { mode: "priv", iface: null } }));
      append([]);
      return;
    }
    if (st.mode === "priv" && (lower === "configure terminal" || lower === "conf t")) {
      setCiscoMode((p) => ({ ...p, [configNode.id]: { mode: "config", iface: null } }));
      append(["Enter configuration commands, one per line."]);
      return;
    }
    if (st.mode === "config" && (cmd === "interface" || cmd === "int") && parts[1]) {
      const norm = parts[1].toLowerCase().replace(/^fastethernet/, "fa");
      if ((configNode.interfaces || []).some((i) => i.name === norm)) {
        setCiscoMode((p) => ({ ...p, [configNode.id]: { mode: "config-if", iface: norm } }));
        append([]);
      } else {
        append(["% Invalid interface"]);
      }
      return;
    }
    if (st.mode === "config-if" && (lower.startsWith("ip address ") || lower.startsWith("ip add ")) && parts[2] && parts[3]) {
      const nextNodes = nodes.map((n) =>
        n.id === configNode.id
          ? {
              ...n,
              interfaces: (n.interfaces || []).map((i) =>
                i.name === st.iface ? { ...i, ip: parts[2], mask: parts[3] } : i
              ),
            }
          : n
      );
      append([], nextNodes);
      return;
    }
    if (st.mode === "config-if" && (lower === "no shutdown" || lower === "no sh")) {
      const nextNodes = nodes.map((n) =>
        n.id === configNode.id
          ? {
              ...n,
              interfaces: (n.interfaces || []).map((i) =>
                i.name === st.iface ? { ...i, up: true } : i
              ),
            }
          : n
      );
      append([`%LINK-5-CHANGED: Interface ${st.iface}, changed state to up`], nextNodes);
      return;
    }
    if (cmd === "exit") {
      setCiscoMode((p) => ({
        ...p,
        [configNode.id]: {
          mode: st.mode === "config-if" ? "config" : st.mode === "config" ? "priv" : "user",
          iface: null,
        },
      }));
      append([]);
      return;
    }
    append(["% Invalid input detected at '^' marker."]);
  }

  function iconFor(type: NetDeviceType) {
    switch (type) {
      case "pc": return <Monitor className="w-5 h-5" />;
      case "laptop": return <Laptop className="w-5 h-5" />;
      case "phone": return <Smartphone className="w-5 h-5" />;
      case "server": return <Server className="w-5 h-5" />;
      case "switch": return <Network className="w-5 h-5" />;
      case "router": return <RouterIcon className="w-5 h-5" />;
      case "ap": return <Wifi className="w-5 h-5" />;
    }
  }

  const totalCliLines = Object.values(cliHistory).reduce(
    (sum, lines) => sum + (Array.isArray(lines) ? lines.length : 0),
    0
  );

  return (
    <div
      className={
        isFullscreen
          ? "fixed inset-3 z-[70] flex flex-col bg-white rounded-2xl border-2 border-indigo-400 shadow-2xl overflow-hidden"
          : `flex flex-col bg-white rounded-xl border border-slate-200 overflow-hidden ${heightClass}`
      }
    >
      <div className="bg-slate-900 text-white px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
        <div className="flex flex-wrap items-center gap-1.5">
          {!readOnly ? (
            <>
              <button type="button" onClick={() => setTool("select")} className={`px-2 py-1 rounded-lg font-semibold inline-flex items-center gap-1 cursor-pointer ${tool === "select" ? "bg-indigo-600" : "bg-slate-800"}`}><MousePointer2 className="w-3.5 h-3.5" /> Pilih</button>
              <button type="button" onClick={() => setTool("cable_straight")} className={`px-2 py-1 rounded-lg font-semibold inline-flex items-center gap-1 cursor-pointer ${tool === "cable_straight" ? "bg-emerald-600" : "bg-slate-800"}`}><Cable className="w-3.5 h-3.5" /> Straight</button>
              <button type="button" onClick={() => setTool("cable_cross")} className={`px-2 py-1 rounded-lg font-semibold inline-flex items-center gap-1 cursor-pointer ${tool === "cable_cross" ? "bg-amber-600" : "bg-slate-800"}`}><Cable className="w-3.5 h-3.5" /> Cross</button>
              <button type="button" onClick={() => setTool("cable_wireless")} className={`px-2 py-1 rounded-lg font-semibold inline-flex items-center gap-1 cursor-pointer ${tool === "cable_wireless" ? "bg-cyan-600" : "bg-slate-800"}`}><Wifi className="w-3.5 h-3.5" /> Wireless</button>
              <button type="button" onClick={() => { setTool("pdu"); setPduStartId(null); }} className={`px-2 py-1 rounded-lg font-semibold inline-flex items-center gap-1 cursor-pointer ${tool === "pdu" ? "bg-purple-600" : "bg-slate-800"}`}><Mail className="w-3.5 h-3.5" /> Ping</button>
              <button type="button" onClick={() => setTool("delete")} className={`px-2 py-1 rounded-lg font-semibold inline-flex items-center gap-1 cursor-pointer ${tool === "delete" ? "bg-red-600" : "bg-slate-800 text-red-300"}`}><Trash2 className="w-3.5 h-3.5" /> Hapus</button>
            </>
          ) : (
            <>
              <button type="button" onClick={() => { setTool("select"); setPduStartId(null); }} className={`px-2.5 py-1 rounded-lg font-semibold inline-flex items-center gap-1 cursor-pointer ${tool === "select" ? "bg-indigo-600" : "bg-slate-800 hover:bg-slate-700"}`}><MousePointer2 className="w-3.5 h-3.5" /> Inspeksi</button>
              <button type="button" onClick={() => { setTool("pdu"); setPduStartId(null); }} className={`px-2.5 py-1 rounded-lg font-semibold inline-flex items-center gap-1 cursor-pointer ${tool === "pdu" ? "bg-purple-600" : "bg-slate-800 hover:bg-slate-700"}`}><Mail className="w-3.5 h-3.5" /> Test Ping</button>
              <button type="button" onClick={() => setShowCliModal((v) => !v)} className={`px-2.5 py-1 rounded-lg font-semibold inline-flex items-center gap-1 cursor-pointer ${showCliModal ? "bg-emerald-600" : "bg-slate-800 hover:bg-slate-700 text-emerald-300"}`}><Terminal className="w-3.5 h-3.5" /> Histori CLI ({totalCliLines})</button>
            </>
          )}
        </div>
        <button
          type="button"
          onClick={() => setIsFullscreen((v) => !v)}
          className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
          title={isFullscreen ? "Keluar tampilan penuh" : "Lihat jawaban secara penuh"}
        >
          {isFullscreen ? (
            <>
              <Minimize2 className="w-3.5 h-3.5" /> Tutup Layar Penuh
            </>
          ) : (
            <>
              <Maximize2 className="w-3.5 h-3.5" /> Lihat Penuh
            </>
          )}
        </button>
      </div>

      {!readOnly && (
        <div className="bg-slate-50 border-b border-slate-200 px-3 py-1.5 flex flex-wrap gap-1.5 text-xs shrink-0">
          {(["pc", "laptop", "phone", "switch", "router", "server", "ap"] as NetDeviceType[]).map((t) => (
            <button key={t} type="button" onClick={() => addDevice(t)} className="px-2 py-1 rounded-lg bg-white border border-slate-200 hover:bg-indigo-50 text-slate-700 font-semibold cursor-pointer uppercase text-[11px]">
              + {t}
            </button>
          ))}
        </div>
      )}

      {toast && (
        <div className="bg-amber-50 border-b border-amber-200 px-3 py-1.5 text-[11px] font-semibold text-amber-900">
          {toast}
        </div>
      )}

      <div className="flex-1 flex min-h-0 overflow-hidden">
        <div
          ref={canvasRef}
          className="flex-1 relative overflow-auto bg-slate-100"
          style={{
            backgroundImage: "radial-gradient(#cbd5e1 1px, transparent 1px)",
            backgroundSize: "18px 18px",
          }}
        >
          <div className="relative w-[1000px] h-[650px]">
            <svg width={1000} height={650} className="absolute inset-0 pointer-events-none">
              {links.map((l) => {
                const a = nodes.find((n) => n.id === l.sourceId);
                const b = nodes.find((n) => n.id === l.targetId);
                if (!a || !b) return null;
                const valid = validateCableConnection(a.type, b.type, l.cableType).valid;
                return (
                  <line
                    key={l.id}
                    x1={a.x}
                    y1={a.y}
                    x2={b.x}
                    y2={b.y}
                    stroke={valid ? "#1e293b" : "#ef4444"}
                    strokeWidth={2.5}
                    strokeDasharray={l.cableType === "crossover" ? "6 4" : l.cableType === "wireless" ? "3 4" : undefined}
                  />
                );
              })}
            </svg>

            {nodes.map((node) => (
              <div
                key={node.id}
                onPointerDown={(e) => {
                  if (readOnly || tool !== "select") return;
                  const rect = canvasRef.current?.getBoundingClientRect();
                  if (!rect) return;
                  dragOff.current = {
                    dx: e.clientX - rect.left + (canvasRef.current?.scrollLeft || 0) - node.x,
                    dy: e.clientY - rect.top + (canvasRef.current?.scrollTop || 0) - node.y,
                  };
                  setDraggingId(node.id);
                  try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch {}
                }}
                onPointerMove={(e) => {
                  if (draggingId !== node.id || readOnly) return;
                  const rect = canvasRef.current?.getBoundingClientRect();
                  if (!rect) return;
                  const nx = Math.max(30, Math.min(960, e.clientX - rect.left + (canvasRef.current?.scrollLeft || 0) - dragOff.current.dx));
                  const ny = Math.max(30, Math.min(610, e.clientY - rect.top + (canvasRef.current?.scrollTop || 0) - dragOff.current.dy));
                  emit({ nodes: nodes.map((n) => (n.id === node.id ? { ...n, x: nx, y: ny } : n)) });
                }}
                onPointerUp={() => setDraggingId(null)}
                onClick={() => handleNodeClick(node)}
                onDoubleClick={() => setConfigNodeId(node.id)}
                style={{ left: node.x - 28, top: node.y - 28, touchAction: "none" }}
                className="absolute w-14 flex flex-col items-center cursor-pointer select-none"
              >
                <div className="w-11 h-11 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow">
                  {iconFor(node.type)}
                </div>
                <span className="mt-1 px-1.5 py-0.5 rounded bg-white/90 text-[10px] font-bold text-slate-800 shadow-2xs">
                  {node.label}
                </span>
                {node.ip && (
                  <span className="text-[9px] font-mono text-slate-600">{node.ip}</span>
                )}
              </div>
            ))}
          </div>
        </div>

        {configNode && (
          <div className="w-64 bg-white border-l border-slate-200 flex flex-col shrink-0 text-xs">
            <div className="p-2.5 border-b border-slate-200 flex items-center justify-between">
              <span className="font-bold text-slate-900">{configNode.label}</span>
              <button type="button" onClick={() => setConfigNodeId(null)} className="p-1 rounded hover:bg-slate-100 cursor-pointer"><X className="w-3.5 h-3.5" /></button>
            </div>
            <div className="flex border-b border-slate-200 text-[11px] font-semibold">
              <button type="button" onClick={() => setInspectorTab("gui")} className={`flex-1 py-1.5 inline-flex items-center justify-center gap-1 cursor-pointer ${inspectorTab === "gui" ? "text-indigo-700 border-b-2 border-indigo-600" : "text-slate-500"}`}><Sliders className="w-3 h-3" /> Config</button>
              <button type="button" onClick={() => setInspectorTab("cli")} className={`flex-1 py-1.5 inline-flex items-center justify-center gap-1 cursor-pointer ${inspectorTab === "cli" ? "text-indigo-700 border-b-2 border-indigo-600" : "text-slate-500"}`}><Terminal className="w-3 h-3" /> CLI</button>
            </div>

            {inspectorTab === "gui" ? (
              <div className="p-3 space-y-2.5 overflow-y-auto">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Nama Perangkat
                  </label>
                  <input
                    type="text"
                    disabled={readOnly}
                    value={configNode.label}
                    onChange={(e) =>
                      emit({
                        nodes: nodes.map((n) =>
                          n.id === configNode.id ? { ...n, label: e.target.value } : n
                        ),
                      })
                    }
                    className="w-full px-2 py-1 rounded border border-slate-300 text-xs font-semibold"
                  />
                </div>

                {(configNode.type === "pc" || configNode.type === "laptop" || configNode.type === "phone" || configNode.type === "server") && (
                  <>
                    {configNode.type !== "server" && !readOnly && (
                      <div className="flex gap-2">
                        <button type="button" onClick={() => emit({ nodes: nodes.map((n) => n.id === configNode.id ? { ...n, ipMode: "static" } : n) })} className={`flex-1 py-1 rounded border text-[11px] font-semibold cursor-pointer ${(configNode.ipMode || "static") === "static" ? "bg-indigo-50 border-indigo-400 text-indigo-700" : "border-slate-200"}`}>Statis</button>
                        <button type="button" onClick={() => {
                          const lease = requestDhcpLease({ nodes, links }, configNode.id);
                          emit({ nodes: nodes.map((n) => n.id === configNode.id ? { ...n, ipMode: "dhcp", ip: lease.ip, mask: lease.mask, gateway: lease.gateway } : n) });
                        }} className={`flex-1 py-1 rounded border text-[11px] font-semibold cursor-pointer ${configNode.ipMode === "dhcp" ? "bg-indigo-50 border-indigo-400 text-indigo-700" : "border-slate-200"}`}>DHCP</button>
                      </div>
                    )}
                    <input type="text" disabled={readOnly} value={configNode.ip} onChange={(e) => emit({ nodes: nodes.map((n) => n.id === configNode.id ? { ...n, ip: e.target.value } : n) })} placeholder="IPv4 (192.168.1.10)" className="w-full px-2 py-1 rounded border border-slate-300 font-mono text-xs" />
                    <input type="text" disabled={readOnly} value={configNode.mask} onChange={(e) => emit({ nodes: nodes.map((n) => n.id === configNode.id ? { ...n, mask: e.target.value } : n) })} placeholder="Mask (255.255.255.0)" className="w-full px-2 py-1 rounded border border-slate-300 font-mono text-xs" />
                    <input type="text" disabled={readOnly} value={configNode.gateway} onChange={(e) => emit({ nodes: nodes.map((n) => n.id === configNode.id ? { ...n, gateway: e.target.value } : n) })} placeholder="Gateway (192.168.1.1)" className="w-full px-2 py-1 rounded border border-slate-300 font-mono text-xs" />
                  </>
                )}

                {configNode.type === "router" && (
                  <div className="space-y-2.5 pt-1">
                    <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px] space-y-1.5">
                      <p className="font-bold">Setting IP Router Khusus di CLI</p>
                      <p>
                        Tab <strong>Config</strong> digunakan untuk menambah slot{" "}
                        <strong>FastEthernet</strong>. Konfigurasi IP dilakukan lewat tab{" "}
                        <strong>CLI</strong>.
                      </p>
                      <button
                        type="button"
                        onClick={() => setInspectorTab("cli")}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-900 text-white text-[10px] font-semibold cursor-pointer"
                      >
                        <Terminal className="w-3 h-3" /> Buka CLI Router
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <p className="font-bold text-slate-700 uppercase text-[10px]">
                          Slot FastEthernet ({(configNode.interfaces || []).length}/8)
                        </p>
                        {!readOnly && (
                          <button
                            type="button"
                            onClick={handleAddRouterSlot}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-semibold cursor-pointer"
                          >
                            <Plus className="w-3 h-3" /> Tambah Slot
                          </button>
                        )}
                      </div>

                      <div className="space-y-1.5">
                        {(configNode.interfaces || createDefaultRouterInterfaces()).map((iface) => (
                          <div
                            key={iface.name}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between"
                          >
                            <div>
                              <p className="font-mono font-bold text-slate-800 text-[11px]">
                                FastEthernet {iface.name.replace("fa", "")} ({iface.name})
                              </p>
                              <p className="font-mono text-[10px] text-slate-500">
                                IP: {iface.ip || "unassigned"}
                              </p>
                            </div>
                            <span
                              className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold ${
                                iface.up
                                  ? "bg-emerald-100 text-emerald-700"
                                  : "bg-red-100 text-red-700"
                              }`}
                            >
                              {iface.up ? "UP" : "DOWN"}
                            </span>
                          </div>
                        ))}
                      </div>

                      {!readOnly && (configNode.interfaces || []).length > 2 && (
                        <button
                          type="button"
                          onClick={handleRemoveLastRouterSlot}
                          className="w-full py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 text-[10px] font-semibold cursor-pointer"
                        >
                          Hapus Slot Terakhir (
                          {
                            (configNode.interfaces || [])[
                              (configNode.interfaces || []).length - 1
                            ]?.name
                          }
                          )
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {(configNode.type === "switch" || configNode.type === "ap") && (
                  <p className="text-[11px] text-slate-500 italic bg-slate-50 p-2 rounded-lg border border-slate-200">
                    Perangkat Layer 2 meneruskan frame secara otomatis ke perangkat yang terhubung dengan kabel yang valid.
                  </p>
                )}
              </div>
            ) : (
              <div className="flex-1 flex flex-col bg-slate-950 text-emerald-400 font-mono text-[10px] overflow-hidden">
                <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
                  {(cliHistory[configNode.id] || []).map((line, i) => (
                    <p key={i} className="whitespace-pre-wrap break-words">{line}</p>
                  ))}
                </div>
                {!readOnly && (
                  <form onSubmit={handleCliSubmit} className="p-1.5 border-t border-slate-800 flex gap-1">
                    <input type="text" value={cliInput} onChange={(e) => setCliInput(e.target.value)} placeholder="Perintah CLI..." className="flex-1 bg-transparent text-white focus:outline-none text-[11px]" />
                  </form>
                )}
              </div>
            )}
          </div>
        )}

        {/* PANEL HISTORI CLI LENGKAP SEMUA PERANGKAT */}
        {showCliModal && (
          <div className="w-80 sm:w-96 bg-slate-950 text-slate-100 border-l border-slate-800 flex flex-col shrink-0 text-xs overflow-hidden">
            <div className="px-3 py-2 border-b border-slate-800 flex items-center justify-between bg-slate-900">
              <span className="font-bold text-emerald-400 inline-flex items-center gap-1.5">
                <Terminal className="w-3.5 h-3.5" /> Histori CLI Mahasiswa ({totalCliLines} baris)
              </span>
              <button
                type="button"
                onClick={() => setShowCliModal(false)}
                className="p-1 rounded hover:bg-slate-800 text-slate-400 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-3 font-mono text-[11px]">
              {nodes.filter((n) => (cliHistory[n.id] || []).length > 0).length === 0 ? (
                <p className="text-slate-400 italic">
                  Belum ada perintah CLI yang dijalankan mahasiswa pada perangkat mana pun.
                </p>
              ) : (
                nodes
                  .filter((n) => (cliHistory[n.id] || []).length > 0)
                  .map((n) => (
                    <div
                      key={n.id}
                      className="rounded-lg border border-slate-800 bg-slate-900/80 overflow-hidden"
                    >
                      <div className="px-2.5 py-1.5 bg-slate-800/90 text-cyan-300 font-bold flex items-center justify-between">
                        <span>
                          {n.label} ({n.type.toUpperCase()})
                        </span>
                        <span className="text-[10px] text-slate-400">
                          {(cliCommands[n.id] || []).length} cmd
                        </span>
                      </div>
                      <div className="p-2.5 space-y-0.5 text-emerald-400 max-h-56 overflow-y-auto">
                        {(cliHistory[n.id] || []).map((line, idx) => (
                          <p key={idx} className="whitespace-pre-wrap break-words">
                            {line}
                          </p>
                        ))}
                      </div>
                    </div>
                  ))
              )}
            </div>
          </div>
        )}
      </div>

      {/* PANEL HASIL TEST PING INTERAKTIF */}
      {pingLogs.length > 0 && (
        <div className="bg-slate-900 border-t border-slate-800 text-white px-3 py-2 max-h-32 overflow-y-auto shrink-0 space-y-1">
          <div className="flex items-center justify-between text-[11px] font-bold text-purple-300">
            <span>Hasil Uji Test Ping ({pingLogs.length})</span>
            <button
              type="button"
              onClick={() => setPingLogs([])}
              className="text-[10px] text-slate-400 hover:text-white cursor-pointer"
            >
              Bersihkan
            </button>
          </div>
          {pingLogs.map((log, i) => (
            <div
              key={i}
              className={`text-[11px] font-mono px-2 py-1 rounded ${
                log.success
                  ? "bg-emerald-950/80 text-emerald-300 border border-emerald-800"
                  : "bg-red-950/80 text-red-300 border border-red-800"
              }`}
            >
              [{log.time}] {log.source} → {log.target}: {log.success ? "✅ BERHASIL" : "❌ GAGAL"} —{" "}
              {log.reason}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
