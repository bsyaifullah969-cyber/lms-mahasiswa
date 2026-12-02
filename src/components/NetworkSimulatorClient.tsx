"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import {
  createDefaultRouterInterfaces,
  getNodeAllIps,
  isValidIpv4,
  requestDhcpLease,
  simulatePing,
  validateCableConnection,
} from "@/lib/networkSim";
import type {
  ActivityLogEntry,
  Assessment,
  NetDeviceType,
  NetLink,
  NetNode,
  NetworkLabSubmission,
  NetworkTopology,
  Profile,
} from "@/types/database";
import {
  ArrowLeft,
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
  Save,
  Send,
  Maximize2,
  ShieldAlert,
  EyeOff,
  CheckCircle2,
  Terminal,
  Sliders,
  PanelLeftClose,
  PanelLeftOpen,
  Loader2,
  FileText,
  Plus,
  RefreshCw,
} from "lucide-react";

interface Props {
  courseId: string;
  courseName: string;
  profile: Profile;
  assessment: Assessment;
  initialSubmission: NetworkLabSubmission | null;
  mode: "student" | "preview" | "review";
  reviewStudentName?: string;
}

type ToolMode =
  | "select"
  | "cable_straight"
  | "cable_cross"
  | "cable_wireless"
  | "pdu"
  | "delete";

export default function NetworkSimulatorClient({
  courseId,
  courseName,
  profile,
  assessment,
  initialSubmission,
  mode,
  reviewStudentName,
}: Props) {
  const isReadOnly = mode === "review" || initialSubmission?.status === "submitted";
  const enforceFullscreen = mode === "student" && initialSubmission?.status !== "submitted";

  const [started, setStarted] = useState<boolean>(!enforceFullscreen);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);
  const [tool, setTool] = useState<ToolMode>("select");

  // Topologi State
  const [nodes, setNodes] = useState<NetNode[]>(() => {
    if (initialSubmission?.topology?.nodes?.length) {
      return initialSubmission.topology.nodes;
    }
    if (assessment.initial_topology?.nodes?.length) {
      return assessment.initial_topology.nodes;
    }
    return [];
  });
  const [links, setLinks] = useState<NetLink[]>(() => {
    if (initialSubmission?.topology?.links?.length) {
      return initialSubmission.topology.links;
    }
    if (assessment.initial_topology?.links?.length) {
      return assessment.initial_topology.links;
    }
    return [];
  });

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [cableStartId, setCableStartId] = useState<string | null>(null);
  const [pduStartId, setPduStartId] = useState<string | null>(null);

  // Dragging
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const dragOffsetRef = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });

  // Inspector & CLI
  const [inspectorTab, setInspectorTab] = useState<"gui" | "cli">("gui");
  const [cliInput, setCliInput] = useState("");
  const [cliInterface, setCliInterface] = useState<string | null>(null);
  const [cliHistory, setCliHistory] = useState<Record<string, string[]>>({});
  const [dhcpStatusMsg, setDhcpStatusMsg] = useState<string | null>(null);
  const [pingLogs, setPingLogs] = useState<
    { timestamp: string; source: string; target: string; success: boolean; detail: string }[]
  >(initialSubmission?.ping_logs || []);

  // Animasi Paket Bergerak
  const [packetAnim, setPacketAnim] = useState<{
    x: number;
    y: number;
    success: boolean;
    visible: boolean;
  }>({ x: 0, y: 0, success: true, visible: false });

  // Save & Submit State
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState<boolean>(
    initialSubmission?.status === "submitted"
  );
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(
    initialSubmission?.last_saved_at || null
  );
  const [statusToast, setStatusToast] = useState<string | null>(null);

  // Anti-Cheat Fullscreen & Split-Screen State
  const [tabSwitchCount, setTabSwitchCount] = useState<number>(
    initialSubmission?.tab_switch_count || 0
  );
  const [totalAwaySeconds, setTotalAwaySeconds] = useState<number>(
    initialSubmission?.total_away_seconds || 0
  );
  const [activityLogs, setActivityLogs] = useState<ActivityLogEntry[]>(
    initialSubmission?.activity_logs || []
  );
  const [splitScreenBlocked, setSplitScreenBlocked] = useState<boolean>(false);
  const [blockReason, setBlockReason] = useState<string>("");

  const leftAtRef = useRef<number | null>(null);
  const nodesRef = useRef(nodes);
  const linksRef = useRef(links);
  const pingLogsRef = useRef(pingLogs);
  const switchCountRef = useRef(tabSwitchCount);
  const awaySecondsRef = useRef(totalAwaySeconds);
  const activityLogsRef = useRef(activityLogs);

  useEffect(() => {
    nodesRef.current = nodes;
  }, [nodes]);
  useEffect(() => {
    linksRef.current = links;
  }, [links]);
  useEffect(() => {
    pingLogsRef.current = pingLogs;
  }, [pingLogs]);
  useEffect(() => {
    switchCountRef.current = tabSwitchCount;
  }, [tabSwitchCount]);
  useEffect(() => {
    awaySecondsRef.current = totalAwaySeconds;
  }, [totalAwaySeconds]);
  useEffect(() => {
    activityLogsRef.current = activityLogs;
  }, [activityLogs]);

  // --- SIMPAN KE SUPABASE (MANUAL & AUTO-SAVE BERKALA) ---
  const saveProgress = useCallback(
    async (
      targetStatus: "draft" | "submitted" = "draft",
      silent: boolean = false
    ) => {
      if (mode !== "student") {
        if (!silent) {
          setStatusToast("Mode Preview/Review: perubahan tidak disimpan ke data mahasiswa.");
          setTimeout(() => setStatusToast(null), 3000);
        }
        return true;
      }

      if (targetStatus === "submitted") setSubmitting(true);
      else if (!silent) setSaving(true);

      const supabase = createClient();
      const now = new Date().toISOString();
      const topologyPayload: NetworkTopology = {
        nodes: nodesRef.current,
        links: linksRef.current,
      };

      const { error } = await supabase.from("network_lab_submissions").upsert(
        {
          assessment_id: assessment.id,
          student_id: profile.id,
          topology: topologyPayload,
          ping_logs: pingLogsRef.current.slice(0, 50),
          status: targetStatus,
          tab_switch_count: switchCountRef.current,
          total_away_seconds: awaySecondsRef.current,
          activity_logs: activityLogsRef.current,
          last_saved_at: now,
          ...(targetStatus === "submitted" ? { submitted_at: now } : {}),
        },
        { onConflict: "assessment_id,student_id" }
      );

      if (targetStatus === "submitted") setSubmitting(false);
      else if (!silent) setSaving(false);

      if (error) {
        if (!silent) alert("Gagal menyimpan simulasi: " + error.message);
        return false;
      }

      setLastSavedAt(now);
      if (targetStatus === "submitted") {
        setSubmitted(true);
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
      } else if (!silent) {
        setStatusToast("Pengerjaan simulasi berhasil disimpan!");
        setTimeout(() => setStatusToast(null), 2500);
      }
      return true;
    },
    [assessment.id, mode, profile.id]
  );

  // AUTO-SAVE BERKALA SETIAP 30 DETIK
  useEffect(() => {
    if (!started || submitted || mode !== "student") return;
    const timer = setInterval(() => {
      saveProgress("draft", true);
    }, 30000);
    return () => clearInterval(timer);
  }, [started, submitted, mode, saveProgress]);

  // --- FULLSCREEN & ANTI SPLIT-SCREEN ---
  const recordViolationStart = useCallback(
    (
      eventType: "tab_hidden" | "window_blur" | "split_screen" | "fullscreen_exit",
      detail: string
    ) => {
      if (!enforceFullscreen || submitted) return;
      if (leftAtRef.current !== null) return;
      leftAtRef.current = Date.now();

      const nextCount = switchCountRef.current + 1;
      const nextLogs: ActivityLogEntry[] = [
        ...activityLogsRef.current,
        { event: eventType, timestamp: new Date().toISOString(), detail },
      ];
      switchCountRef.current = nextCount;
      activityLogsRef.current = nextLogs;
      setTabSwitchCount(nextCount);
      setActivityLogs(nextLogs);
    },
    [enforceFullscreen, submitted]
  );

  const recordViolationEnd = useCallback(() => {
    if (leftAtRef.current === null) return;
    const awaySecs = Math.max(1, Math.round((Date.now() - leftAtRef.current) / 1000));
    leftAtRef.current = null;

    const nextAway = awaySecondsRef.current + awaySecs;
    const nextLogs: ActivityLogEntry[] = [
      ...activityLogsRef.current,
      {
        event: "tab_returned",
        timestamp: new Date().toISOString(),
        away_seconds: awaySecs,
        detail: `Kembali ke Layar Penuh setelah ${awaySecs} detik`,
      },
    ];
    awaySecondsRef.current = nextAway;
    activityLogsRef.current = nextLogs;
    setTotalAwaySeconds(nextAway);
    setActivityLogs(nextLogs);
  }, []);

  const checkScreenIntegrity = useCallback(() => {
    if (!enforceFullscreen || !started || submitted) return;
    if (typeof window === "undefined") return;
    const isDesktop = window.screen.availWidth >= 900;
    if (!isDesktop) {
      setSplitScreenBlocked(false);
      return;
    }

    const isNarrow =
      window.outerWidth < window.screen.availWidth * 0.85 ||
      window.innerWidth < window.screen.availWidth * 0.8;
    const notFs = !!document.fullscreenEnabled && !document.fullscreenElement;

    if (isNarrow) {
      setSplitScreenBlocked(true);
      setBlockReason(
        "Split-Screen / Dual Window terdeteksi! Tutup jendela samping dan klik 'Masuk Layar Penuh' untuk melanjutkan praktikum."
      );
      recordViolationStart("split_screen", "Split-screen / dual window terdeteksi");
    } else if (notFs) {
      setSplitScreenBlocked(true);
      setBlockReason(
        "Anda keluar dari Mode Layar Penuh. Klik tombol di bawah untuk kembali ke Layar Penuh."
      );
      recordViolationStart("fullscreen_exit", "Keluar dari Mode Layar Penuh");
    } else {
      setSplitScreenBlocked(false);
      if (!document.hidden && document.hasFocus()) {
        recordViolationEnd();
      }
    }
  }, [enforceFullscreen, started, submitted, recordViolationEnd, recordViolationStart]);

  async function enterFullscreen() {
    try {
      if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // ignore
    }
    setTimeout(checkScreenIntegrity, 250);
  }

  useEffect(() => {
    if (!enforceFullscreen || !started || submitted) return;

    const onVis = () => {
      if (document.hidden) recordViolationStart("tab_hidden", "Berpindah tab browser");
      else checkScreenIntegrity();
    };
    const onBlur = () =>
      recordViolationStart("window_blur", "Fokus jendela berpindah ke aplikasi lain");
    const onFocus = () => checkScreenIntegrity();
    const onResize = () => checkScreenIntegrity();

    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    window.addEventListener("resize", onResize);
    document.addEventListener("fullscreenchange", onResize);
    const interval = setInterval(checkScreenIntegrity, 2000);
    const init = setTimeout(checkScreenIntegrity, 500);

    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("fullscreenchange", onResize);
      clearInterval(interval);
      clearTimeout(init);
    };
  }, [enforceFullscreen, started, submitted, checkScreenIntegrity, recordViolationStart]);

  async function handleStartLab() {
    try {
      if (
        window.screen.availWidth >= 900 &&
        document.documentElement.requestFullscreen &&
        !document.fullscreenElement
      ) {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // ignore
    }
    setStarted(true);
    saveProgress("draft", true);
  }

  // --- OPERASI PERANGKAT & KABEL ---
  function addDevice(type: NetDeviceType) {
    if (isReadOnly) return;
    const count = nodes.filter((n) => n.type === type).length + 1;
    const prefixMap: Record<NetDeviceType, string> = {
      pc: "PC",
      laptop: "Laptop",
      phone: "Ponsel",
      switch: "Switch",
      router: "Router",
      server: "Server",
      ap: "AP",
    };
    const newNode: NetNode = {
      id: `${type}_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      type,
      label: `${prefixMap[type]}${count}`,
      x: 120 + ((nodes.length * 70) % 420),
      y: 100 + ((nodes.length * 55) % 260),
      ipMode: "static",
      ip: "",
      mask: "255.255.255.0",
      gateway: "",
      interfaces: type === "router" ? createDefaultRouterInterfaces() : undefined,
      dhcpConfig:
        type === "server"
          ? {
              enabled: false,
              startIp: "192.168.1.10",
              mask: "255.255.255.0",
              gateway: "192.168.1.1",
            }
          : undefined,
    };
    setNodes((prev) => [...prev, newNode]);
    setSelectedNodeId(newNode.id);
    setDhcpStatusMsg(null);
    setTool("select");
  }

  function animatePacketAlongPath(path: string[], success: boolean) {
    if (path.length < 2) return;
    const coords = path
      .map((id) => nodesRef.current.find((n) => n.id === id))
      .filter((n): n is NetNode => !!n)
      .map((n) => ({ x: n.x, y: n.y }));

    if (coords.length < 2) return;

    let step = 0;
    const framesPerSegment = 18;
    const totalSegments = coords.length - 1;

    setPacketAnim({ x: coords[0].x, y: coords[0].y, success, visible: true });

    const interval = setInterval(() => {
      step += 1;
      const segIdx = Math.floor(step / framesPerSegment);
      if (segIdx >= totalSegments) {
        clearInterval(interval);
        setTimeout(() => {
          setPacketAnim((p) => ({ ...p, visible: false }));
        }, 400);
        return;
      }
      const t = (step % framesPerSegment) / framesPerSegment;
      const from = coords[segIdx];
      const to = coords[segIdx + 1];
      setPacketAnim({
        x: from.x + (to.x - from.x) * t,
        y: from.y + (to.y - from.y) * t,
        success,
        visible: true,
      });
    }, 25);
  }

  function runPingTest(sourceId: string, targetIp: string, targetLabel?: string) {
    const srcNode = nodes.find((n) => n.id === sourceId);
    const result = simulatePing({ nodes, links }, sourceId, targetIp);
    animatePacketAlongPath(result.path, result.success);

    setCliHistory((prev) => ({
      ...prev,
      [sourceId]: [...(prev[sourceId] || []), `> ping ${targetIp}`, ...result.lines, ""],
    }));

    setPingLogs((prev) => [
      {
        timestamp: new Date().toISOString(),
        source: srcNode?.label || sourceId,
        target: targetLabel ? `${targetLabel} (${targetIp})` : targetIp,
        success: result.success,
        detail: result.reason,
      },
      ...prev.slice(0, 29),
    ]);

    setStatusToast(
      result.success
        ? `✅ Ping berhasil: ${srcNode?.label} → ${targetIp}`
        : `❌ Ping gagal: ${result.reason}`
    );
    setTimeout(() => setStatusToast(null), 4000);
  }

  const isCableTool =
    tool === "cable_straight" || tool === "cable_cross" || tool === "cable_wireless";

  function handleNodeClick(node: NetNode) {
    if (tool === "delete") {
      if (isReadOnly) return;
      setNodes((prev) => prev.filter((n) => n.id !== node.id));
      setLinks((prev) =>
        prev.filter((l) => l.sourceId !== node.id && l.targetId !== node.id)
      );
      if (selectedNodeId === node.id) setSelectedNodeId(null);
      return;
    }

    if (isCableTool) {
      if (isReadOnly) return;
      if (!cableStartId) {
        setCableStartId(node.id);
      } else if (cableStartId === node.id) {
        setCableStartId(null);
      } else {
        const exists = links.some(
          (l) =>
            (l.sourceId === cableStartId && l.targetId === node.id) ||
            (l.sourceId === node.id && l.targetId === cableStartId)
        );
        if (!exists) {
          const startNode = nodes.find((n) => n.id === cableStartId);
          const chosenCable: NetLink["cableType"] =
            tool === "cable_straight"
              ? "straight"
              : tool === "cable_cross"
              ? "crossover"
              : "wireless";

          const check = startNode
            ? validateCableConnection(startNode.type, node.type, chosenCable)
            : { valid: true, reason: "" };

          setLinks((prev) => [
            ...prev,
            {
              id: `link_${Date.now()}`,
              sourceId: cableStartId,
              targetId: node.id,
              cableType: chosenCable,
            },
          ]);

          setStatusToast(
            check.valid
              ? `✅ ${startNode?.label} ↔ ${node.label}: ${check.reason}`
              : `⚠️ ${startNode?.label} ↔ ${node.label}: ${check.reason}`
          );
          setTimeout(() => setStatusToast(null), 4500);
        }
        setCableStartId(null);
      }
      return;
    }

    if (tool === "pdu") {
      if (!pduStartId) {
        setPduStartId(node.id);
      } else if (pduStartId === node.id) {
        setPduStartId(null);
      } else {
        const targetIps = getNodeAllIps(node);
        if (targetIps.length === 0) {
          setStatusToast(`❌ ${node.label} belum memiliki IP Address!`);
          setTimeout(() => setStatusToast(null), 3000);
        } else {
          runPingTest(pduStartId, targetIps[0].ip, node.label);
        }
        setPduStartId(null);
      }
      return;
    }

    // Mode Select
    setSelectedNodeId(node.id);
    setCliInterface(null);
    setDhcpStatusMsg(null);
  }

  function handleMouseDownNode(e: React.MouseEvent, node: NetNode) {
    if (tool !== "select" || isReadOnly) return;
    e.stopPropagation();
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    setDraggingId(node.id);
    dragOffsetRef.current = {
      dx: e.clientX - rect.left - node.x,
      dy: e.clientY - rect.top - node.y,
    };
  }

  function handleCanvasMouseMove(e: React.MouseEvent) {
    if (!draggingId) return;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const nx = Math.max(
      40,
      Math.min(rect.width - 40, e.clientX - rect.left - dragOffsetRef.current.dx)
    );
    const ny = Math.max(
      40,
      Math.min(rect.height - 40, e.clientY - rect.top - dragOffsetRef.current.dy)
    );
    setNodes((prev) => prev.map((n) => (n.id === draggingId ? { ...n, x: nx, y: ny } : n)));
  }

  function handleCanvasMouseUp() {
    setDraggingId(null);
  }

  function updateSelectedNode(patch: Partial<NetNode>) {
    if (!selectedNodeId || isReadOnly) return;
    setNodes((prev) =>
      prev.map((n) => (n.id === selectedNodeId ? { ...n, ...patch } : n))
    );
  }

  function updateRouterInterface(
    ifName: string,
    patch: { ip?: string; mask?: string; up?: boolean }
  ) {
    if (!selectedNodeId || isReadOnly) return;
    setNodes((prev) =>
      prev.map((n) => {
        if (n.id !== selectedNodeId) return n;
        const nextIfs = (n.interfaces || []).map((iface) =>
          iface.name === ifName ? { ...iface, ...patch } : iface
        );
        return { ...n, interfaces: nextIfs };
      })
    );
  }

  // Tambah Slot FastEthernet pada Router (tab Config)
  function handleAddRouterSlot() {
    if (!selectedNodeId || isReadOnly) return;
    setNodes((prev) =>
      prev.map((n) => {
        if (n.id !== selectedNodeId || n.type !== "router") return n;
        const existing = n.interfaces || [];
        if (existing.length >= 8) {
          alert("Maksimal 8 slot FastEthernet pada 1 Router.");
          return n;
        }
        const nextIdx = existing.length;
        return {
          ...n,
          interfaces: [
            ...existing,
            { name: `fa0/${nextIdx}`, ip: "", mask: "255.255.255.0", up: false },
          ],
        };
      })
    );
  }

  function handleRemoveLastRouterSlot() {
    if (!selectedNodeId || isReadOnly) return;
    setNodes((prev) =>
      prev.map((n) => {
        if (n.id !== selectedNodeId || n.type !== "router") return n;
        const existing = n.interfaces || [];
        if (existing.length <= 2) return n;
        return { ...n, interfaces: existing.slice(0, -1) };
      })
    );
  }

  // Mode DHCP vs Statis pada PC, Laptop, Ponsel
  function handleSetIpMode(targetMode: "static" | "dhcp") {
    if (!selectedNodeId || isReadOnly) return;
    if (targetMode === "static") {
      updateSelectedNode({ ipMode: "static" });
      setDhcpStatusMsg(null);
      return;
    }

    const lease = requestDhcpLease({ nodes, links }, selectedNodeId);
    updateSelectedNode({
      ipMode: "dhcp",
      ip: lease.ip,
      mask: lease.mask,
      gateway: lease.gateway,
    });
    setDhcpStatusMsg(lease.message);
  }

  // --- CLI SIMULATOR (PC/Laptop/Ponsel Command Prompt & Cisco IOS Router) ---
  function handleCliSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedNodeId || !cliInput.trim()) return;
    const node = nodes.find((n) => n.id === selectedNodeId);
    if (!node) return;

    const rawCmd = cliInput.trim();
    const parts = rawCmd.split(/\s+/);
    const cmd = parts[0].toLowerCase();
    setCliInput("");

    const appendCli = (lines: string[]) => {
      setCliHistory((prev) => ({
        ...prev,
        [node.id]: [
          ...(prev[node.id] || []),
          `${node.label}${cliInterface ? `(${cliInterface})` : ""}> ${rawCmd}`,
          ...lines,
        ],
      }));
    };

    if (cmd === "clear" || cmd === "cls") {
      setCliHistory((prev) => ({ ...prev, [node.id]: [] }));
      return;
    }

    if (cmd === "help") {
      const slotNames = (node.interfaces || []).map((i) => i.name).join(", ");
      appendCli(
        node.type === "router"
          ? [
              "Perintah Router CLI (Setting IP Router hanya di CLI):",
              "  enable                        - masuk privileged mode",
              "  conf t                        - masuk global config mode",
              `  int <slot>                    - pilih slot (${slotNames || "fa0/0, fa0/1"})`,
              "  ip address <ip> <mask>        - atur IP & Subnet Mask",
              "  no shutdown / shutdown        - aktifkan / matikan interface",
              "  exit                          - keluar dari mode interface",
              "  show ip int brief             - lihat status semua slot",
              "  ping <ip>                     - uji konektivitas ICMP",
              "  clear                         - bersihkan layar",
            ]
          : [
              "Perintah Terminal:",
              "  ipconfig                      - tampilkan konfigurasi IP",
              "  ping <ip>                     - kirim paket ICMP ke IP tujuan",
              "  clear                         - bersihkan layar",
            ]
      );
      return;
    }

    if (cmd === "ping" && parts[1]) {
      runPingTest(node.id, parts[1]);
      return;
    }

    if (cmd === "ipconfig" && node.type !== "router") {
      appendCli([
        `Host Name . . . . : ${node.label}`,
        `IP Mode . . . . . : ${(node.ipMode || "static").toUpperCase()}`,
        `IPv4 Address. . . : ${node.ip || "(belum diatur)"}`,
        `Subnet Mask . . . : ${node.mask || "-"}`,
        `Default Gateway . : ${node.gateway || "(belum diatur)"}`,
      ]);
      return;
    }

    if (node.type === "router") {
      const lower = rawCmd.toLowerCase();
      if (lower === "exit" || lower === "end") {
        setCliInterface(null);
        appendCli(["Keluar dari konfigurasi interface."]);
        return;
      }
      if (lower.startsWith("show ip int")) {
        const rows = (node.interfaces || []).map(
          (i) =>
            `${i.name.padEnd(8)} ${(i.ip || "unassigned").padEnd(16)} ${
              i.up ? "up / up" : "administratively down"
            }`
        );
        appendCli(["Interface IP-Address       Status", ...rows]);
        return;
      }
      if ((cmd === "int" || cmd === "interface") && parts[1]) {
        const targetIf = parts[1].toLowerCase().replace(/^fastethernet/, "fa");
        const found = (node.interfaces || []).find((i) => i.name === targetIf);
        if (!found) {
          const avail = (node.interfaces || []).map((i) => i.name).join(", ");
          appendCli([
            `% Invalid interface '${parts[1]}'. Slot tersedia: ${avail}. (Tambahkan slot di tab Config jika perlu)`,
          ]);
        } else {
          setCliInterface(found.name);
          appendCli([`Masuk konfigurasi interface ${found.name}`]);
        }
        return;
      }
      if (lower.startsWith("ip address") && parts[2] && parts[3]) {
        if (!cliInterface) {
          appendCli(["% Pilih interface dulu, contoh: int fa0/0"]);
          return;
        }
        if (isReadOnly) {
          appendCli(["% Mode read-only."]);
          return;
        }
        if (!isValidIpv4(parts[2]) || !isValidIpv4(parts[3])) {
          appendCli(["% Format IP atau Subnet Mask tidak valid."]);
          return;
        }
        updateRouterInterface(cliInterface, { ip: parts[2], mask: parts[3] });
        appendCli([`IP ${parts[2]} ${parts[3]} diterapkan pada ${cliInterface}.`]);
        return;
      }
      if (lower === "no shutdown" || lower === "no sh") {
        if (!cliInterface) {
          appendCli(["% Pilih interface dulu, contoh: int fa0/0"]);
          return;
        }
        if (!isReadOnly) updateRouterInterface(cliInterface, { up: true });
        appendCli([`%LINK-3-UPDOWN: Interface ${cliInterface}, changed state to up`]);
        return;
      }
      if (lower === "shutdown" || lower === "sh") {
        if (!cliInterface) {
          appendCli(["% Pilih interface dulu, contoh: int fa0/0"]);
          return;
        }
        if (!isReadOnly) updateRouterInterface(cliInterface, { up: false });
        appendCli([`%LINK-5-CHANGED: Interface ${cliInterface}, changed state to down`]);
        return;
      }
      if (lower === "enable" || lower === "conf t" || lower === "configure terminal") {
        appendCli(["OK. Ketik 'int fa0/0' untuk mengonfigurasi interface."]);
        return;
      }
    }

    appendCli([`Perintah '${rawCmd}' tidak dikenali. Ketik 'help' untuk daftar perintah.`]);
  }

  const selectedNode = nodes.find((n) => n.id === selectedNodeId) || null;
  const isClientEndDevice =
    selectedNode?.type === "pc" ||
    selectedNode?.type === "laptop" ||
    selectedNode?.type === "phone";

  function renderDeviceIcon(type: NetDeviceType) {
    switch (type) {
      case "pc":
        return <Monitor className="w-6 h-6" />;
      case "laptop":
        return <Laptop className="w-6 h-6" />;
      case "phone":
        return <Smartphone className="w-6 h-6" />;
      case "server":
        return <Server className="w-6 h-6" />;
      case "switch":
        return <Network className="w-6 h-6" />;
      case "router":
        return <RouterIcon className="w-6 h-6" />;
      case "ap":
        return <Wifi className="w-6 h-6" />;
    }
  }

  // --- HALAMAN PRA-MULAI (KHUSUS MAHASISWA UNTUK MASUK FULLSCREEN) ---
  if (!started) {
    return (
      <div className="max-w-2xl mx-auto space-y-4">
        <Link
          href={`/courses/${courseId}`}
          className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-indigo-600"
        >
          <ArrowLeft className="w-4 h-4" /> Kembali ke {courseName}
        </Link>

        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-5">
          <div>
            <span className="px-2.5 py-0.5 rounded-full bg-cyan-50 text-cyan-800 text-xs font-bold">
              Praktikum Simulasi Jaringan
            </span>
            <h1 className="text-2xl font-bold text-slate-900 mt-2">{assessment.title}</h1>
            {assessment.description && (
              <p className="text-sm text-slate-600 mt-1">{assessment.description}</p>
            )}
          </div>

          {assessment.lab_instructions && (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 whitespace-pre-wrap">
              <p className="font-bold text-slate-900 mb-1">Ringkasan Soal Praktikum:</p>
              {assessment.lab_instructions}
            </div>
          )}

          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs space-y-1.5">
            <p className="font-bold flex items-center gap-1.5 text-sm">
              <ShieldAlert className="w-4 h-4" /> Peraturan Praktikum Simulasi Jaringan
            </p>
            <ul className="list-disc pl-4 space-y-1">
              <li>
                Praktikum dikerjakan dalam <strong>Mode Layar Penuh (Fullscreen)</strong> seperti
                pada Quiz (anti split-screen / dual window).
              </li>
              <li>
                Pilih jenis kabel yang tepat (<strong>Straight</strong>,{" "}
                <strong>Cross-Over</strong>, atau <strong>Wireless</strong>). Setting IP Router
                hanya dilakukan di <strong>CLI</strong>.
              </li>
              <li>
                Pekerjaan <strong>tersimpan otomatis setiap 30 detik</strong> dan tersedia tombol{" "}
                <strong>Simpan (Save)</strong> manual.
              </li>
            </ul>
          </div>

          <button
            type="button"
            onClick={handleStartLab}
            className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
          >
            <Maximize2 className="w-4 h-4" />
            Masuk Layar Penuh &amp; Buka Simulator Jaringan
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-[calc(100vh-4rem)] min-h-[620px] bg-slate-100 rounded-2xl border border-slate-200 overflow-hidden relative">
      {/* OVERLAY PEMBLOKIR SPLIT-SCREEN / KELUAR FULLSCREEN */}
      {splitScreenBlocked && (
        <div className="fixed inset-0 z-50 bg-slate-950/95 backdrop-blur-md flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white rounded-2xl p-6 text-center space-y-4 shadow-2xl border-2 border-red-500">
            <div className="w-14 h-14 rounded-2xl bg-red-100 text-red-600 flex items-center justify-center mx-auto">
              <ShieldAlert className="w-8 h-8" />
            </div>
            <h2 className="text-xl font-bold text-red-700">
              Praktikum Diblokir Sementara!
            </h2>
            <p className="text-sm text-slate-700">{blockReason}</p>
            <p className="text-xs font-semibold text-red-600 bg-red-50 p-2.5 rounded-xl border border-red-200">
              Pelanggaran tercatat: {tabSwitchCount}x ({totalAwaySeconds} detik)
            </p>
            <button
              type="button"
              onClick={enterFullscreen}
              className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Maximize2 className="w-4 h-4" />
              Kembali ke Mode Layar Penuh
            </button>
          </div>
        </div>
      )}

      {/* TOP HEADER BAR */}
      <div className="bg-slate-900 text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href={
              mode === "review"
                ? `/courses/${courseId}/assessments/${assessment.id}/results`
                : `/courses/${courseId}`
            }
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
            title="Kembali"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <button
            type="button"
            onClick={() => setSidebarOpen(!sidebarOpen)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold cursor-pointer"
            title="Tampilkan/Sembunyikan Sidebar Soal"
          >
            {sidebarOpen ? (
              <PanelLeftClose className="w-4 h-4" />
            ) : (
              <PanelLeftOpen className="w-4 h-4" />
            )}
            Soal
          </button>
          <div className="min-w-0">
            <p className="text-sm font-bold truncate">
              {assessment.title}
              {mode === "preview" && (
                <span className="ml-2 px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px]">
                  Testing Dosen
                </span>
              )}
              {mode === "review" && (
                <span className="ml-2 px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300 text-[10px]">
                  Review: {reviewStudentName || "Mahasiswa"}
                </span>
              )}
            </p>
            <p className="text-[11px] text-slate-400 truncate">
              {lastSavedAt
                ? `Tersimpan otomatis: ${new Date(lastSavedAt).toLocaleTimeString("id-ID")}`
                : "Auto-save aktif setiap 30 detik"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {mode === "student" && (
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                tabSwitchCount > 0
                  ? "bg-red-500/20 text-red-300"
                  : "bg-emerald-500/20 text-emerald-300"
              }`}
            >
              <EyeOff className="w-3.5 h-3.5" />
              {tabSwitchCount}x
            </span>
          )}

          {!isReadOnly && (
            <>
              <button
                type="button"
                onClick={() => saveProgress("draft", false)}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
              >
                {saving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                Simpan
              </button>

              {mode === "student" && (
                <button
                  type="button"
                  onClick={() => {
                    if (
                      confirm(
                        "Kumpulkan praktikum simulasi jaringan sekarang? Setelah dikumpulkan, topologi akan dikunci untuk dinilai dosen."
                      )
                    ) {
                      saveProgress("submitted", false);
                    }
                  }}
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                >
                  {submitting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  Kumpulkan
                </button>
              )}
            </>
          )}

          {submitted && mode === "student" && (
            <span className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 text-xs font-bold">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Sudah Dikumpulkan
              {initialSubmission?.grade !== null &&
                initialSubmission?.grade !== undefined &&
                ` · Nilai: ${initialSubmission.grade}`}
            </span>
          )}
        </div>
      </div>

      {/* TOOLBAR PERANGKAT & PILIHAN KABEL MANUAL */}
      <div className="bg-white border-b border-slate-200 px-3 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Alat Interaksi */}
          <button
            type="button"
            onClick={() => {
              setTool("select");
              setCableStartId(null);
              setPduStartId(null);
            }}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
              tool === "select"
                ? "bg-indigo-600 text-white"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200"
            }`}
          >
            <MousePointer2 className="w-3.5 h-3.5" /> Pilih
          </button>

          {/* 3 PILIHAN KABEL MANUAL: STRAIGHT, CROSS, WIRELESS */}
          {!isReadOnly && (
            <>
              <button
                type="button"
                onClick={() => {
                  setTool("cable_straight");
                  setCableStartId(null);
                  setPduStartId(null);
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  tool === "cable_straight"
                    ? "bg-slate-900 text-white"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
                title="Kabel Straight-Through (perangkat berbeda layer)"
              >
                <Cable className="w-3.5 h-3.5" /> Straight
              </button>
              <button
                type="button"
                onClick={() => {
                  setTool("cable_cross");
                  setCableStartId(null);
                  setPduStartId(null);
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  tool === "cable_cross"
                    ? "bg-amber-600 text-white"
                    : "bg-amber-50 text-amber-800 hover:bg-amber-100"
                }`}
                title="Kabel Cross-Over (perangkat sejenis/sama layer)"
              >
                <Cable className="w-3.5 h-3.5" /> Cross
              </button>
              <button
                type="button"
                onClick={() => {
                  setTool("cable_wireless");
                  setCableStartId(null);
                  setPduStartId(null);
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  tool === "cable_wireless"
                    ? "bg-sky-600 text-white"
                    : "bg-sky-50 text-sky-700 hover:bg-sky-100"
                }`}
                title="Koneksi Wireless (AP ↔ Laptop / Ponsel)"
              >
                <Wifi className="w-3.5 h-3.5" /> Wireless
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => {
              setTool("pdu");
              setCableStartId(null);
              setPduStartId(null);
            }}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
              tool === "pdu"
                ? "bg-emerald-600 text-white"
                : "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
            }`}
          >
            <Mail className="w-3.5 h-3.5" /> Ping PDU
          </button>

          {!isReadOnly && (
            <button
              type="button"
              onClick={() => {
                setTool("delete");
                setCableStartId(null);
                setPduStartId(null);
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                tool === "delete"
                  ? "bg-red-600 text-white"
                  : "bg-red-50 text-red-700 hover:bg-red-100"
              }`}
            >
              <Trash2 className="w-3.5 h-3.5" /> Hapus
            </button>
          )}

          {!isReadOnly && <div className="w-px h-5 bg-slate-300 mx-0.5" />}

          {/* Tambah Perangkat: PC, Laptop, Ponsel, Switch, Router, Server, AP */}
          {!isReadOnly && (
            <>
              <button
                type="button"
                onClick={() => addDevice("pc")}
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                <Monitor className="w-3.5 h-3.5" /> +PC
              </button>
              <button
                type="button"
                onClick={() => addDevice("laptop")}
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                <Laptop className="w-3.5 h-3.5" /> +Laptop
              </button>
              <button
                type="button"
                onClick={() => addDevice("phone")}
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                <Smartphone className="w-3.5 h-3.5" /> +Ponsel
              </button>
              <button
                type="button"
                onClick={() => addDevice("switch")}
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                <Network className="w-3.5 h-3.5" /> +Switch
              </button>
              <button
                type="button"
                onClick={() => addDevice("router")}
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                <RouterIcon className="w-3.5 h-3.5" /> +Router
              </button>
              <button
                type="button"
                onClick={() => addDevice("server")}
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                <Server className="w-3.5 h-3.5" /> +Server
              </button>
              <button
                type="button"
                onClick={() => addDevice("ap")}
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                <Wifi className="w-3.5 h-3.5" /> +AP
              </button>
            </>
          )}
        </div>

        <div className="text-[11px] text-slate-500">
          {isCableTool &&
            (cableStartId
              ? "Klik perangkat tujuan untuk menyambungkan..."
              : `Mode ${
                  tool === "cable_straight"
                    ? "Kabel Straight"
                    : tool === "cable_cross"
                    ? "Kabel Cross-Over"
                    : "Wireless"
                }: klik perangkat pertama`)}
          {tool === "pdu" &&
            (pduStartId
              ? "Klik perangkat tujuan untuk mengirim Ping..."
              : "Klik perangkat sumber pengirim Ping")}
          {tool === "delete" && "Klik perangkat atau kabel untuk menghapus"}
          {tool === "select" && `${nodes.length} perangkat · ${links.length} koneksi`}
        </div>
      </div>

      {/* TOAST STATUS */}
      {statusToast && (
        <div className="bg-slate-800 text-white text-xs font-medium px-4 py-2 text-center shrink-0">
          {statusToast}
        </div>
      )}

      {/* BODY: SIDEBAR SOAL + KANVAS + INSPECTOR */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* SIDEBAR KIRI: SOAL & INSTRUKSI DARI DOSEN */}
        {sidebarOpen && (
          <aside className="w-72 bg-white border-r border-slate-200 flex flex-col shrink-0 overflow-hidden">
            <div className="px-4 py-3 bg-indigo-50 border-b border-indigo-100 flex items-center gap-2">
              <FileText className="w-4 h-4 text-indigo-700" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-indigo-900">
                Soal Praktikum Dosen
              </h3>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
              <div>
                <p className="font-bold text-slate-900 text-sm">{assessment.title}</p>
                {assessment.description && (
                  <p className="text-slate-600 mt-1">{assessment.description}</p>
                )}
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 whitespace-pre-wrap text-slate-800 leading-relaxed">
                {assessment.lab_instructions ||
                  "Rancang topologi jaringan, pilih kabel yang tepat (Straight/Cross/Wireless), atur IP di PC/Laptop/Ponsel (Statis/DHCP) & Router (via CLI), lalu uji Ping."}
              </div>

              {/* Legenda Kabel */}
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 text-[11px]">
                <p className="font-bold text-slate-700 uppercase">Legenda Koneksi</p>
                <div className="flex items-center gap-2">
                  <span className="w-6 h-0.5 bg-slate-800 inline-block" /> Straight (beda layer)
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-6 h-0.5 border-t-2 border-dashed border-amber-600 inline-block" />{" "}
                  Cross-Over (sama layer)
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-6 h-0.5 border-t-2 border-dotted border-sky-500 inline-block" />{" "}
                  Wireless (AP ↔ Laptop/Ponsel)
                </div>
                <div className="flex items-center gap-2 pt-1 text-slate-500">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" /> Valid ·{" "}
                  <span className="w-2.5 h-2.5 rounded-full bg-red-500 inline-block" /> Kabel Salah
                </div>
              </div>

              {/* Log Pengujian Ping */}
              <div className="space-y-2 pt-2 border-t border-slate-200">
                <p className="font-bold text-slate-700 uppercase text-[11px]">
                  Riwayat Uji Ping ({pingLogs.length})
                </p>
                {pingLogs.length === 0 ? (
                  <p className="text-slate-400 italic">
                    Belum ada uji Ping. Gunakan &quot;Ping PDU&quot; atau Terminal CLI.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {pingLogs.slice(0, 8).map((log, i) => (
                      <div
                        key={i}
                        className={`p-2 rounded-lg border text-[11px] ${
                          log.success
                            ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                            : "bg-red-50 border-red-200 text-red-800"
                        }`}
                      >
                        <p className="font-bold">
                          {log.success ? "✅" : "❌"} {log.source} → {log.target}
                        </p>
                        <p className="opacity-85 mt-0.5">{log.detail}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </aside>
        )}

        {/* KANVAS TOPOLOGI INTERAKTIF */}
        <div
          ref={canvasRef}
          onMouseMove={handleCanvasMouseMove}
          onMouseUp={handleCanvasMouseUp}
          onMouseLeave={handleCanvasMouseUp}
          onClick={() => {
            if (tool === "select") setSelectedNodeId(null);
          }}
          className="flex-1 relative overflow-hidden bg-[radial-gradient(#cbd5e1_1px,transparent_1px)] [background-size:20px_20px] select-none"
        >
          {/* SVG KABEL & ANIMASI PAKET */}
          <svg className="absolute inset-0 w-full h-full pointer-events-none">
            {links.map((link) => {
              const src = nodes.find((n) => n.id === link.sourceId);
              const tgt = nodes.find((n) => n.id === link.targetId);
              if (!src || !tgt) return null;

              const cableValid = validateCableConnection(
                src.type,
                tgt.type,
                link.cableType
              ).valid;

              const strokeColor =
                link.cableType === "wireless"
                  ? "#0284c7"
                  : link.cableType === "crossover"
                  ? "#d97706"
                  : "#1e293b";

              const dashArray =
                link.cableType === "wireless"
                  ? "3 5"
                  : link.cableType === "crossover"
                  ? "7 4"
                  : undefined;

              const dotColor = cableValid ? "#22c55e" : "#ef4444";

              return (
                <g key={link.id}>
                  <line
                    x1={src.x}
                    y1={src.y}
                    x2={tgt.x}
                    y2={tgt.y}
                    stroke={cableValid ? strokeColor : "#ef4444"}
                    strokeWidth={2.5}
                    strokeDasharray={dashArray}
                    className={
                      tool === "delete"
                        ? "pointer-events-auto cursor-pointer hover:stroke-red-600"
                        : ""
                    }
                    onClick={(e) => {
                      if (tool === "delete" && !isReadOnly) {
                        e.stopPropagation();
                        setLinks((prev) => prev.filter((l) => l.id !== link.id));
                      }
                    }}
                  />
                  <circle
                    cx={src.x + (tgt.x - src.x) * 0.22}
                    cy={src.y + (tgt.y - src.y) * 0.22}
                    r={4}
                    fill={dotColor}
                  />
                  <circle
                    cx={tgt.x + (src.x - tgt.x) * 0.22}
                    cy={tgt.y + (src.y - tgt.y) * 0.22}
                    r={4}
                    fill={dotColor}
                  />
                </g>
              );
            })}

            {packetAnim.visible && (
              <circle
                cx={packetAnim.x}
                cy={packetAnim.y}
                r={9}
                fill={packetAnim.success ? "#10b981" : "#ef4444"}
                stroke="#ffffff"
                strokeWidth={2.5}
              />
            )}
          </svg>

          {/* PERANGKAT (NODES) */}
          {nodes.map((node) => {
            const isSelected = selectedNodeId === node.id;
            const isSourceActive = cableStartId === node.id || pduStartId === node.id;
            const ips = getNodeAllIps(node);
            const displayIp =
              node.type === "router"
                ? ips
                    .filter((i) => i.ip)
                    .map((i) => `${i.port}:${i.ip}${i.up ? "" : "(down)"}`)
                    .join(" | ")
                : node.ip;

            const iconBg: Record<NetDeviceType, string> = {
              pc: "bg-indigo-600 text-white",
              laptop: "bg-violet-600 text-white",
              phone: "bg-pink-600 text-white",
              server: "bg-slate-800 text-white",
              switch: "bg-emerald-600 text-white",
              router: "bg-amber-600 text-white",
              ap: "bg-sky-600 text-white",
            };

            return (
              <div
                key={node.id}
                style={{ left: node.x, top: node.y }}
                onMouseDown={(e) => handleMouseDownNode(e, node)}
                onClick={(e) => {
                  e.stopPropagation();
                  handleNodeClick(node);
                }}
                className={`absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center cursor-pointer group ${
                  tool === "select" && !isReadOnly ? "cursor-grab active:cursor-grabbing" : ""
                }`}
              >
                <div
                  className={`w-12 h-12 rounded-2xl flex items-center justify-center shadow-md transition ${
                    iconBg[node.type]
                  } ${
                    isSelected
                      ? "ring-4 ring-indigo-300 scale-105"
                      : isSourceActive
                      ? "ring-4 ring-emerald-400 animate-pulse"
                      : "hover:scale-105"
                  }`}
                >
                  {renderDeviceIcon(node.type)}
                </div>
                <span className="mt-1 px-2 py-0.5 rounded bg-white/90 border border-slate-200 text-[11px] font-bold text-slate-800 shadow-xs whitespace-nowrap">
                  {node.label}
                </span>
                {displayIp && (
                  <span className="mt-0.5 px-1.5 py-0.5 rounded bg-slate-900/80 text-white font-mono text-[10px] whitespace-nowrap">
                    {displayIp}
                    {node.ipMode === "dhcp" ? " (DHCP)" : ""}
                  </span>
                )}
              </div>
            );
          })}

          {nodes.length === 0 && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <div className="bg-white/90 border border-slate-200 rounded-2xl p-6 text-center max-w-sm shadow-xs">
                <Network className="w-10 h-10 text-indigo-400 mx-auto mb-2" />
                <p className="font-bold text-slate-800 text-sm">Kanvas Topologi Kosong</p>
                <p className="text-xs text-slate-500 mt-1">
                  Tambahkan perangkat (<strong>+PC, +Laptop, +Ponsel, +Switch, +Router, +Server, +AP</strong>)
                  lalu pilih jenis kabel (<strong>Straight / Cross / Wireless</strong>) di toolbar atas.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* PANEL INSPECTOR KANAN (CONFIG & CLI PERANGKAT TERPILIH) */}
        {selectedNode && (
          <aside className="w-80 bg-white border-l border-slate-200 flex flex-col shrink-0 overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <div>
                <p className="font-bold text-slate-900 text-sm">{selectedNode.label}</p>
                <p className="text-[11px] text-slate-500 uppercase">{selectedNode.type}</p>
              </div>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => setInspectorTab("gui")}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                    inspectorTab === "gui"
                      ? "bg-indigo-600 text-white"
                      : "bg-slate-200 text-slate-700"
                  }`}
                >
                  <Sliders className="w-3 h-3" /> Config
                </button>
                {(isClientEndDevice ||
                  selectedNode.type === "server" ||
                  selectedNode.type === "router") && (
                  <button
                    type="button"
                    onClick={() => setInspectorTab("cli")}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                      inspectorTab === "cli"
                        ? "bg-slate-900 text-white"
                        : "bg-slate-200 text-slate-700"
                    }`}
                  >
                    <Terminal className="w-3 h-3" /> CLI
                  </button>
                )}
              </div>
            </div>

            {inspectorTab === "gui" ? (
              <div className="flex-1 overflow-y-auto p-4 space-y-3 text-xs">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Hostname / Label
                  </label>
                  <input
                    type="text"
                    disabled={isReadOnly}
                    value={selectedNode.label}
                    onChange={(e) => updateSelectedNode({ label: e.target.value })}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-xs disabled:bg-slate-100"
                  />
                </div>

                {/* PC, LAPTOP, PONSEL: PILIHAN IP DHCP ATAU STATIS */}
                {isClientEndDevice && (
                  <div className="space-y-3 pt-1">
                    <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                      <p className="font-bold text-slate-700 text-[11px] uppercase">
                        Konfigurasi IP Address
                      </p>
                      <div className="flex items-center gap-3">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-slate-800">
                          <input
                            type="radio"
                            name={`ipmode_${selectedNode.id}`}
                            disabled={isReadOnly}
                            checked={(selectedNode.ipMode || "static") === "static"}
                            onChange={() => handleSetIpMode("static")}
                            className="accent-indigo-600"
                          />
                          Statis
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-slate-800">
                          <input
                            type="radio"
                            name={`ipmode_${selectedNode.id}`}
                            disabled={isReadOnly}
                            checked={selectedNode.ipMode === "dhcp"}
                            onChange={() => handleSetIpMode("dhcp")}
                            className="accent-indigo-600"
                          />
                          DHCP
                        </label>
                        {selectedNode.ipMode === "dhcp" && !isReadOnly && (
                          <button
                            type="button"
                            onClick={() => handleSetIpMode("dhcp")}
                            className="ml-auto inline-flex items-center gap-1 px-2 py-1 rounded bg-indigo-50 text-indigo-700 text-[10px] font-semibold cursor-pointer hover:bg-indigo-100"
                            title="Minta ulang IP dari DHCP"
                          >
                            <RefreshCw className="w-3 h-3" /> Request
                          </button>
                        )}
                      </div>
                      {dhcpStatusMsg && (
                        <p
                          className={`text-[11px] font-medium p-2 rounded-lg ${
                            dhcpStatusMsg.includes("successful")
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-amber-50 text-amber-800"
                          }`}
                        >
                          {dhcpStatusMsg}
                        </p>
                      )}
                    </div>

                    <div>
                      <label className="block font-medium text-slate-700 mb-1">
                        IPv4 Address
                      </label>
                      <input
                        type="text"
                        disabled={isReadOnly || selectedNode.ipMode === "dhcp"}
                        value={selectedNode.ip}
                        onChange={(e) => updateSelectedNode({ ip: e.target.value })}
                        placeholder="192.168.1.10"
                        className="w-full px-3 py-1.5 rounded-lg border border-slate-300 font-mono text-xs disabled:bg-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">
                        Subnet Mask
                      </label>
                      <input
                        type="text"
                        disabled={isReadOnly || selectedNode.ipMode === "dhcp"}
                        value={selectedNode.mask}
                        onChange={(e) => updateSelectedNode({ mask: e.target.value })}
                        placeholder="255.255.255.0"
                        className="w-full px-3 py-1.5 rounded-lg border border-slate-300 font-mono text-xs disabled:bg-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">
                        Default Gateway
                      </label>
                      <input
                        type="text"
                        disabled={isReadOnly || selectedNode.ipMode === "dhcp"}
                        value={selectedNode.gateway}
                        onChange={(e) => updateSelectedNode({ gateway: e.target.value })}
                        placeholder="192.168.1.1"
                        className="w-full px-3 py-1.5 rounded-lg border border-slate-300 font-mono text-xs disabled:bg-slate-100"
                      />
                    </div>
                  </div>
                )}

                {/* SERVER: IP STATIS + LAYANAN DHCP SERVER */}
                {selectedNode.type === "server" && (
                  <div className="space-y-3">
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">
                        IPv4 Address Server
                      </label>
                      <input
                        type="text"
                        disabled={isReadOnly}
                        value={selectedNode.ip}
                        onChange={(e) => updateSelectedNode({ ip: e.target.value })}
                        placeholder="192.168.1.2"
                        className="w-full px-3 py-1.5 rounded-lg border border-slate-300 font-mono text-xs disabled:bg-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">
                        Subnet Mask
                      </label>
                      <input
                        type="text"
                        disabled={isReadOnly}
                        value={selectedNode.mask}
                        onChange={(e) => updateSelectedNode({ mask: e.target.value })}
                        placeholder="255.255.255.0"
                        className="w-full px-3 py-1.5 rounded-lg border border-slate-300 font-mono text-xs disabled:bg-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">
                        Default Gateway
                      </label>
                      <input
                        type="text"
                        disabled={isReadOnly}
                        value={selectedNode.gateway}
                        onChange={(e) => updateSelectedNode({ gateway: e.target.value })}
                        placeholder="192.168.1.1"
                        className="w-full px-3 py-1.5 rounded-lg border border-slate-300 font-mono text-xs disabled:bg-slate-100"
                      />
                    </div>

                    <div className="p-3 rounded-xl bg-indigo-50/70 border border-indigo-200 space-y-2">
                      <label className="inline-flex items-center gap-2 font-bold text-indigo-900 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={isReadOnly}
                          checked={!!selectedNode.dhcpConfig?.enabled}
                          onChange={(e) =>
                            updateSelectedNode({
                              dhcpConfig: {
                                enabled: e.target.checked,
                                startIp: selectedNode.dhcpConfig?.startIp || "192.168.1.10",
                                mask: selectedNode.dhcpConfig?.mask || "255.255.255.0",
                                gateway: selectedNode.dhcpConfig?.gateway || "192.168.1.1",
                              },
                            })
                          }
                          className="accent-indigo-600"
                        />
                        Aktifkan Layanan DHCP Server
                      </label>
                      {selectedNode.dhcpConfig?.enabled && (
                        <div className="space-y-2 pt-1">
                          <div>
                            <label className="block text-[11px] text-slate-600 mb-0.5">
                              Start IP Address Pool
                            </label>
                            <input
                              type="text"
                              disabled={isReadOnly}
                              value={selectedNode.dhcpConfig.startIp}
                              onChange={(e) =>
                                updateSelectedNode({
                                  dhcpConfig: {
                                    ...selectedNode.dhcpConfig!,
                                    startIp: e.target.value,
                                  },
                                })
                              }
                              className="w-full px-2.5 py-1 rounded-lg border border-slate-300 font-mono text-xs bg-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-slate-600 mb-0.5">
                              Subnet Mask Pool
                            </label>
                            <input
                              type="text"
                              disabled={isReadOnly}
                              value={selectedNode.dhcpConfig.mask}
                              onChange={(e) =>
                                updateSelectedNode({
                                  dhcpConfig: {
                                    ...selectedNode.dhcpConfig!,
                                    mask: e.target.value,
                                  },
                                })
                              }
                              className="w-full px-2.5 py-1 rounded-lg border border-slate-300 font-mono text-xs bg-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-slate-600 mb-0.5">
                              Default Gateway Pool
                            </label>
                            <input
                              type="text"
                              disabled={isReadOnly}
                              value={selectedNode.dhcpConfig.gateway}
                              onChange={(e) =>
                                updateSelectedNode({
                                  dhcpConfig: {
                                    ...selectedNode.dhcpConfig!,
                                    gateway: e.target.value,
                                  },
                                })
                              }
                              className="w-full px-2.5 py-1 rounded-lg border border-slate-300 font-mono text-xs bg-white"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* ROUTER CONFIG: HANYA UNTUK MENAMBAH SLOT FAST ETHERNET (SETTING IP HANYA DI CLI) */}
                {selectedNode.type === "router" && (
                  <div className="space-y-3 pt-1">
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px] space-y-1.5">
                      <p className="font-bold">Setting IP Router Khusus di CLI</p>
                      <p>
                        Tab <strong>Config</strong> hanya digunakan untuk menambah modul slot{" "}
                        <strong>FastEthernet</strong>. Untuk mengatur IP Address &amp;{" "}
                        <code>no shutdown</code>, gunakan tab <strong>CLI</strong>.
                      </p>
                      <button
                        type="button"
                        onClick={() => setInspectorTab("cli")}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 text-white text-[11px] font-semibold cursor-pointer mt-1"
                      >
                        <Terminal className="w-3 h-3" /> Buka Terminal CLI Router
                      </button>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <p className="font-bold text-slate-700 uppercase text-[11px]">
                          Slot FastEthernet ({(selectedNode.interfaces || []).length}/8)
                        </p>
                        {!isReadOnly && (
                          <button
                            type="button"
                            onClick={handleAddRouterSlot}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-semibold cursor-pointer"
                          >
                            <Plus className="w-3 h-3" /> Tambah Slot
                          </button>
                        )}
                      </div>

                      <div className="space-y-1.5">
                        {(selectedNode.interfaces || []).map((iface) => (
                          <div
                            key={iface.name}
                            className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between"
                          >
                            <div>
                              <p className="font-mono font-bold text-slate-800">
                                FastEthernet {iface.name.replace("fa", "")} ({iface.name})
                              </p>
                              <p className="font-mono text-[10px] text-slate-500">
                                IP: {iface.ip || "unassigned"}
                              </p>
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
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

                      {!isReadOnly && (selectedNode.interfaces || []).length > 2 && (
                        <button
                          type="button"
                          onClick={handleRemoveLastRouterSlot}
                          className="w-full py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 text-[11px] font-semibold cursor-pointer"
                        >
                          Hapus Slot Terakhir (
                          {
                            (selectedNode.interfaces || [])[
                              (selectedNode.interfaces || []).length - 1
                            ]?.name
                          }
                          )
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {(selectedNode.type === "switch" || selectedNode.type === "ap") && (
                  <p className="text-slate-500 italic">
                    Perangkat Layer 2 meneruskan frame secara otomatis ke perangkat yang
                    terhubung dengan kabel yang valid.
                  </p>
                )}
              </div>
            ) : (
              /* TAB TERMINAL / CLI */
              <div className="flex-1 flex flex-col bg-slate-950 text-emerald-400 font-mono text-[11px] overflow-hidden">
                <div className="flex-1 overflow-y-auto p-3 space-y-1">
                  <p className="text-slate-400">
                    Terminal {selectedNode.label} — ketik &apos;help&apos; untuk daftar perintah.
                  </p>
                  {(cliHistory[selectedNode.id] || []).map((line, i) => (
                    <p key={i} className="whitespace-pre-wrap break-words">
                      {line}
                    </p>
                  ))}
                </div>
                <form
                  onSubmit={handleCliSubmit}
                  className="p-2 border-t border-slate-800 flex items-center gap-1.5 bg-slate-900"
                >
                  <span className="text-emerald-500 shrink-0">
                    {selectedNode.label}
                    {cliInterface ? `(${cliInterface})` : ""}&gt;
                  </span>
                  <input
                    type="text"
                    value={cliInput}
                    onChange={(e) => setCliInput(e.target.value)}
                    placeholder={
                      selectedNode.type === "router"
                        ? "int fa0/0 | ip address 192.168.1.1 255.255.255.0"
                        : "ping 192.168.1.2"
                    }
                    className="flex-1 bg-transparent text-white focus:outline-none text-xs"
                  />
                </form>
              </div>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
