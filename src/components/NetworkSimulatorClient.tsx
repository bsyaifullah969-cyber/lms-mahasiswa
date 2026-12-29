"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { createClient } from "@/lib/supabase/client";
import type { ProctorEvent } from "@/components/CameraProctorWidget";
import RemoteCheckBanner from "@/components/RemoteCheckBanner";

const CameraProctorWidget = dynamic(
  () => import("@/components/CameraProctorWidget"),
  { ssr: false }
);
import {
  ensureCameraStream,
  sendProctorEvidenceToBackend,
  stopAllProctorStreams,
} from "@/lib/proctorMedia";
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
  Clock,
  ZoomIn,
  ZoomOut,
  X,
  Lock,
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

type CiscoMode = "user" | "priv" | "config" | "config-if" | "dhcp-config";

interface CiscoCliState {
  mode: CiscoMode;
  iface: string | null;
  poolName?: string | null;
}

const CANVAS_W = 2000;
const CANVAS_H = 1400;

type KeyboardLockNav = Navigator & {
  keyboard?: {
    lock?: (keys?: string[]) => Promise<void>;
    unlock?: () => void;
  };
};

export default function NetworkSimulatorClient({
  courseId,
  courseName,
  profile,
  assessment,
  initialSubmission,
  mode,
  reviewStudentName,
}: Props) {
  // Save & Submit State (dideklarasikan di atas agar isReadOnly langsung aktif saat mahasiswa selesai mengumpulkan)
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [submitted, setSubmitted] = useState<boolean>(
    initialSubmission?.status === "submitted"
  );

  const isReadOnly = mode === "review" || submitted;
  const enforceFullscreen = mode === "student" && !submitted;
  const requireCamera = mode === "student" && !submitted && assessment.require_camera !== false;
  const [cameraReady, setCameraReady] = useState<boolean>(!requireCamera);
  const [cameraStatusLabel, setCameraStatusLabel] = useState<string>(
    requireCamera ? "Mempersiapkan Kamera & Data Training..." : ""
  );
  const [cameraPaused, setCameraPaused] = useState<boolean>(false);
  const [cameraPauseReason, setCameraPauseReason] = useState<string>("");

  const [started, setStarted] = useState<boolean>(!enforceFullscreen);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);
  const [tool, setTool] = useState<ToolMode>("select");
  const [zoom, setZoom] = useState<number>(1);

  // Timer Praktikum Jaringan (jika duration_minutes null/0 -> Tanpa Batas Waktu)
  const hasTimeLimit =
    assessment.duration_minutes !== null &&
    assessment.duration_minutes !== undefined &&
    assessment.duration_minutes > 0;
  const durationSec = hasTimeLimit ? (assessment.duration_minutes || 60) * 60 : 0;
  const [secondsLeft, setSecondsLeft] = useState<number>(durationSec);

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

  // Pisahkan selectedNodeId (highlight di kanvas) vs configNodeId (buka panel konfigurasi via DOUBLE KLIK)
  const requireRemoteCheck =
    mode === "student" && !submitted && assessment.require_remote_check !== false;
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [isRemoteBlocked, setIsRemoteBlocked] = useState<boolean>(requireRemoteCheck);
  const [configNodeId, setConfigNodeId] = useState<string | null>(null);
  const [cableStartId, setCableStartId] = useState<string | null>(null);
  const [pduStartId, setPduStartId] = useState<string | null>(null);

  // Pointer Dragging (Desktop Mouse + Mobile Touch)
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const canvasSurfaceRef = useRef<HTMLDivElement | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const dragOffsetRef = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  const didDragRef = useRef<boolean>(false);
  const lastTapRef = useRef<{ nodeId: string; time: number }>({ nodeId: "", time: 0 });

  // Inspector & Cisco IOS CLI State (histori CLI dimuat & disimpan permanen bersama topologi)
  const [inspectorTab, setInspectorTab] = useState<"gui" | "cli">("gui");
  const [cliInput, setCliInput] = useState("");
  const [ciscoStates, setCiscoStates] = useState<Record<string, CiscoCliState>>({});
  const [cliHistory, setCliHistory] = useState<Record<string, string[]>>(
    () => initialSubmission?.topology?.cliHistory || {}
  );
  const [cliCommands, setCliCommands] = useState<Record<string, string[]>>(
    () => initialSubmission?.topology?.cliCommands || {}
  );
  const [cmdCursor, setCmdCursor] = useState<number>(-1);
  const [cmdDraft, setCmdDraft] = useState<string>("");
  const [showCliReviewModal, setShowCliReviewModal] = useState<boolean>(false);
  const cliScrollRef = useRef<HTMLDivElement | null>(null);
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
  const graceUntilRef = useRef<number>(0);
  const blurTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nodesRef = useRef(nodes);
  const linksRef = useRef(links);
  const cliHistoryRef = useRef(cliHistory);
  const cliCommandsRef = useRef(cliCommands);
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
    cliHistoryRef.current = cliHistory;
  }, [cliHistory]);
  useEffect(() => {
    cliCommandsRef.current = cliCommands;
  }, [cliCommands]);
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

      // Kunci permanen jika sudah dikumpulkan: mahasiswa hanya bisa melihat, tidak bisa simpan/kumpulkan ulang
      if (submitted) {
        return false;
      }

      if (targetStatus === "submitted") {
        setShowSubmitModal(false);
        setSubmitting(true);
      } else if (!silent) {
        setSaving(true);
      }

      const supabase = createClient();
      const now = new Date().toISOString();
      const topologyPayload: NetworkTopology = {
        nodes: nodesRef.current,
        links: linksRef.current,
        cliHistory: cliHistoryRef.current,
        cliCommands: cliCommandsRef.current,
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
        setTool("select");
        setCableStartId(null);
        setPduStartId(null);
        setSplitScreenBlocked(false);
        setStatusToast(
          "Praktikum berhasil dikumpulkan! Lembar kerja kini dikunci (Mode Lihat Saja)."
        );
        setTimeout(() => setStatusToast(null), 4000);
        (navigator as KeyboardLockNav).keyboard?.unlock?.();
        stopAllProctorStreams();
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
      } else if (!silent) {
        setStatusToast("Pengerjaan simulasi berhasil disimpan!");
        setTimeout(() => setStatusToast(null), 2500);
      }
      return true;
    },
    [assessment.id, mode, profile.id, submitted]
  );

  // AUTO-SAVE BERKALA SETIAP 30 DETIK
  useEffect(() => {
    if (!started || submitted || mode !== "student") return;
    const timer = setInterval(() => {
      saveProgress("draft", true);
    }, 30000);
    return () => clearInterval(timer);
  }, [started, submitted, mode, saveProgress]);

  // COUNTDOWN TIMER PRAKTIKUM JARINGAN (hanya aktif jika dosen mengaktifkan batas waktu & kamera aktif)
  useEffect(() => {
    if (!started || submitted || mode !== "student" || !hasTimeLimit || cameraPaused) return;
    const interval = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          saveProgress("submitted", false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [started, submitted, mode, hasTimeLimit, cameraPaused, saveProgress]);

  // --- FULLSCREEN (KELUAR DENGAN CTRL+ESC) & ANTI SPLIT-SCREEN ---
  const setFullscreenGrace = useCallback((ms = 2500) => {
    graceUntilRef.current = Date.now() + ms;
    if (blurTimeoutRef.current) {
      clearTimeout(blurTimeoutRef.current);
      blurTimeoutRef.current = null;
    }
  }, []);

  const isInGracePeriod = useCallback(() => Date.now() < graceUntilRef.current, []);

  const recordViolationStart = useCallback(
    (
      eventType: "tab_hidden" | "window_blur" | "split_screen" | "fullscreen_exit",
      detail: string
    ) => {
      if (!enforceFullscreen || submitted || isInGracePeriod()) return;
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
    [enforceFullscreen, isInGracePeriod, submitted]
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
    if (!enforceFullscreen || !started || submitted || isInGracePeriod()) return;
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
        "Anda keluar dari Mode Layar Penuh. Klik tombol di bawah untuk kembali ke Layar Penuh (gunakan Ctrl+Esc jika ingin keluar layar penuh)."
      );
      recordViolationStart("fullscreen_exit", "Keluar dari Mode Layar Penuh");
    } else {
      setSplitScreenBlocked(false);
      if (!document.hidden && document.hasFocus()) {
        recordViolationEnd();
      }
    }
  }, [enforceFullscreen, isInGracePeriod, started, submitted, recordViolationEnd, recordViolationStart]);

  async function enterFullscreen() {
    setFullscreenGrace(2500);
    setSplitScreenBlocked(false);
    try {
      if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
        await (navigator as KeyboardLockNav).keyboard?.lock?.(["Escape"]);
      }
    } catch {
      // ignore
    }
    recordViolationEnd();
  }

  // Listener Ctrl+Esc untuk keluar dari Mode Layar Penuh
  useEffect(() => {
    if (!started) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        if (e.ctrlKey) {
          (navigator as KeyboardLockNav).keyboard?.unlock?.();
          if (document.fullscreenElement) {
            document.exitFullscreen().catch(() => {});
          }
        } else if (document.fullscreenElement) {
          e.preventDefault();
          setStatusToast("Untuk keluar dari Layar Penuh, tekan tombol Ctrl + Esc.");
          setTimeout(() => setStatusToast(null), 2500);
        }
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [started]);

  useEffect(() => {
    if (!enforceFullscreen || !started || submitted) return;

    const onVis = () => {
      if (isInGracePeriod()) return;
      if (document.hidden) recordViolationStart("tab_hidden", "Berpindah tab browser");
      else checkScreenIntegrity();
    };
    const onBlur = () => {
      if (isInGracePeriod()) return;
      if (blurTimeoutRef.current) clearTimeout(blurTimeoutRef.current);
      blurTimeoutRef.current = setTimeout(() => {
        if (isInGracePeriod()) return;
        if (!document.hasFocus() && !document.hidden) {
          recordViolationStart("window_blur", "Fokus jendela berpindah ke aplikasi lain");
        }
      }, 350);
    };
    const onFocus = () => {
      if (blurTimeoutRef.current) {
        clearTimeout(blurTimeoutRef.current);
        blurTimeoutRef.current = null;
      }
      if (!isInGracePeriod()) checkScreenIntegrity();
    };
    const onResize = () => {
      if (document.fullscreenElement) {
        setFullscreenGrace(1500);
        setSplitScreenBlocked(false);
        recordViolationEnd();
        return;
      }
      if (!isInGracePeriod()) checkScreenIntegrity();
    };

    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    window.addEventListener("resize", onResize);
    document.addEventListener("fullscreenchange", onResize);
    const interval = setInterval(checkScreenIntegrity, 2000);

    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("fullscreenchange", onResize);
      clearInterval(interval);
      if (blurTimeoutRef.current) clearTimeout(blurTimeoutRef.current);
    };
  }, [
    enforceFullscreen,
    started,
    submitted,
    checkScreenIntegrity,
    isInGracePeriod,
    recordViolationEnd,
    recordViolationStart,
    setFullscreenGrace,
  ]);

  async function handleStartLab() {
    setFullscreenGrace(3000);
    try {
      if (
        window.screen.availWidth >= 900 &&
        document.documentElement.requestFullscreen &&
        !document.fullscreenElement
      ) {
        await document.documentElement.requestFullscreen();
        await (navigator as KeyboardLockNav).keyboard?.lock?.(["Escape"]);
      }
    } catch {
      // ignore
    }
    setFullscreenGrace(2500);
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

    const scrollEl = scrollContainerRef.current;
    const viewX = scrollEl ? (scrollEl.scrollLeft + 140) / zoom : 140;
    const viewY = scrollEl ? (scrollEl.scrollTop + 110) / zoom : 110;

    const newNode: NetNode = {
      id: `${type}_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      type,
      label: `${prefixMap[type]}${count}`,
      x: Math.min(CANVAS_W - 80, viewX + ((nodes.length * 65) % 360)),
      y: Math.min(CANVAS_H - 80, viewY + ((nodes.length * 50) % 240)),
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
    // Jangan langsung membuka panel konfigurasi! (Hanya highlight di kanvas)
    setSelectedNodeId(newNode.id);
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
      [sourceId]: [...(prev[sourceId] || []), `ping ${targetIp}`, ...result.lines, ""],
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

  function openDeviceConfig(node: NetNode) {
    setSelectedNodeId(node.id);
    setConfigNodeId(node.id);
    setDhcpStatusMsg(null);
    setCmdCursor(-1);
    setCmdDraft("");
    setCliInput("");
  }

  function handleNodeClick(node: NetNode) {
    if (didDragRef.current) {
      didDragRef.current = false;
      return;
    }

    if (tool === "delete") {
      if (isReadOnly) return;
      setNodes((prev) => prev.filter((n) => n.id !== node.id));
      setLinks((prev) =>
        prev.filter((l) => l.sourceId !== node.id && l.targetId !== node.id)
      );
      if (selectedNodeId === node.id) setSelectedNodeId(null);
      if (configNodeId === node.id) setConfigNodeId(null);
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

          const pickFreeRouterPort = (rNode: NetNode | undefined): string | undefined => {
            if (!rNode || rNode.type !== "router") return undefined;
            const usedPorts = new Set<string>();
            links.forEach((l) => {
              if (l.sourceId === rNode.id && l.sourcePort) usedPorts.add(l.sourcePort);
              if (l.targetId === rNode.id && l.targetPort) usedPorts.add(l.targetPort);
            });
            const freeIf = (rNode.interfaces || []).find((i) => !usedPorts.has(i.name));
            return freeIf?.name;
          };

          const sourcePort = pickFreeRouterPort(startNode);
          const targetPort = pickFreeRouterPort(node);

          setLinks((prev) => [
            ...prev,
            {
              id: `link_${Date.now()}`,
              sourceId: cableStartId,
              targetId: node.id,
              sourcePort,
              targetPort,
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

    // Mode Select: single click hanya men-select, double-tap (mobile) membuka konfigurasi
    setSelectedNodeId(node.id);
    const now = Date.now();
    if (lastTapRef.current.nodeId === node.id && now - lastTapRef.current.time < 350) {
      openDeviceConfig(node);
      lastTapRef.current = { nodeId: "", time: 0 };
    } else {
      lastTapRef.current = { nodeId: node.id, time: now };
    }
  }

  // POINTER EVENTS (Berfungsi mulus di Desktop Mouse & Layar Sentuh Mobile!)
  function handlePointerDownNode(e: React.PointerEvent, node: NetNode) {
    if (tool !== "select" || isReadOnly) return;
    e.stopPropagation();
    const surface = canvasSurfaceRef.current;
    if (!surface) return;
    const rect = surface.getBoundingClientRect();
    const pointerX = (e.clientX - rect.left) / zoom;
    const pointerY = (e.clientY - rect.top) / zoom;

    didDragRef.current = false;
    setDraggingId(node.id);
    dragOffsetRef.current = {
      dx: pointerX - node.x,
      dy: pointerY - node.y,
    };

    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  }

  function handlePointerMoveNode(e: React.PointerEvent, node: NetNode) {
    if (draggingId !== node.id) return;
    const surface = canvasSurfaceRef.current;
    if (!surface) return;
    const rect = surface.getBoundingClientRect();
    const pointerX = (e.clientX - rect.left) / zoom;
    const pointerY = (e.clientY - rect.top) / zoom;
    const nx = Math.max(40, Math.min(CANVAS_W - 40, pointerX - dragOffsetRef.current.dx));
    const ny = Math.max(40, Math.min(CANVAS_H - 40, pointerY - dragOffsetRef.current.dy));

    if (Math.abs(nx - node.x) > 2 || Math.abs(ny - node.y) > 2) {
      didDragRef.current = true;
    }
    setNodes((prev) => prev.map((n) => (n.id === node.id ? { ...n, x: nx, y: ny } : n)));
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

  function updateConfigNode(patch: Partial<NetNode>) {
    if (!configNodeId || isReadOnly) return;
    setNodes((prev) =>
      prev.map((n) => (n.id === configNodeId ? { ...n, ...patch } : n))
    );
  }

  function updateRouterInterface(
    ifName: string,
    patch: { ip?: string; mask?: string; up?: boolean }
  ) {
    if (!configNodeId || isReadOnly) return;
    setNodes((prev) =>
      prev.map((n) => {
        if (n.id !== configNodeId) return n;
        const nextIfs = (n.interfaces || []).map((iface) =>
          iface.name === ifName ? { ...iface, ...patch } : iface
        );
        return { ...n, interfaces: nextIfs };
      })
    );
  }

  function handleAddRouterSlot() {
    if (!configNodeId || isReadOnly) return;
    setNodes((prev) =>
      prev.map((n) => {
        if (n.id !== configNodeId || n.type !== "router") return n;
        const existing = n.interfaces || [];
        if (existing.length >= 8) {
          alert("Maksimal 8 slot FastEthernet pada 1 Router.");
          return n;
        }
        return {
          ...n,
          interfaces: [
            ...existing,
            { name: `fa0/${existing.length}`, ip: "", mask: "255.255.255.0", up: false },
          ],
        };
      })
    );
  }

  function handleRemoveLastRouterSlot() {
    if (!configNodeId || isReadOnly) return;
    setNodes((prev) =>
      prev.map((n) => {
        if (n.id !== configNodeId || n.type !== "router") return n;
        const existing = n.interfaces || [];
        if (existing.length <= 2) return n;
        return { ...n, interfaces: existing.slice(0, -1) };
      })
    );
  }

  function handleSetIpMode(targetMode: "static" | "dhcp") {
    if (!configNodeId || isReadOnly) return;
    if (targetMode === "static") {
      updateConfigNode({ ipMode: "static" });
      setDhcpStatusMsg(null);
      return;
    }

    const lease = requestDhcpLease({ nodes, links }, configNodeId);
    updateConfigNode({
      ipMode: "dhcp",
      ip: lease.ip,
      mask: lease.mask,
      gateway: lease.gateway,
      dns: lease.dns,
    });
    setDhcpStatusMsg(lease.message);
  }

  // --- CISCO IOS CLI STATE MACHINE (TANPA /help) ---
  function getCiscoState(nodeId: string): CiscoCliState {
    return ciscoStates[nodeId] || { mode: "user", iface: null, poolName: null };
  }

  function getCiscoPrompt(node: NetNode): string {
    if (node.type !== "router") return `${node.label}>`;
    const st = getCiscoState(node.id);
    switch (st.mode) {
      case "user":
        return `${node.label}>`;
      case "priv":
        return `${node.label}#`;
      case "config":
        return `${node.label}(config)#`;
      case "config-if":
        return `${node.label}(config-if)#`;
      case "dhcp-config":
        return `${node.label}(dhcp-config)#`;
    }
  }

  // Auto-scroll output CLI ke baris paling bawah saat ada perintah baru
  useEffect(() => {
    if (cliScrollRef.current) {
      cliScrollRef.current.scrollTop = cliScrollRef.current.scrollHeight;
    }
  }, [cliHistory, configNodeId, inspectorTab]);

  // Navigasi histori perintah CLI dengan tombol panah Atas (ArrowUp) & Bawah (ArrowDown)
  function handleCliKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!configNodeId) return;
    const cmds = cliCommands[configNodeId] || [];
    if (e.key === "ArrowUp") {
      if (cmds.length === 0) return;
      e.preventDefault();
      if (cmdCursor === -1) {
        setCmdDraft(cliInput);
        const lastIdx = cmds.length - 1;
        setCmdCursor(lastIdx);
        setCliInput(cmds[lastIdx]);
      } else {
        const prevIdx = Math.max(0, cmdCursor - 1);
        setCmdCursor(prevIdx);
        setCliInput(cmds[prevIdx]);
      }
    } else if (e.key === "ArrowDown") {
      if (cmdCursor === -1) return;
      e.preventDefault();
      if (cmdCursor + 1 >= cmds.length) {
        setCmdCursor(-1);
        setCliInput(cmdDraft);
      } else {
        const nextIdx = cmdCursor + 1;
        setCmdCursor(nextIdx);
        setCliInput(cmds[nextIdx]);
      }
    }
  }

  function handleCliSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!configNodeId || !cliInput.trim()) return;
    const node = nodes.find((n) => n.id === configNodeId);
    if (!node) return;

    const rawCmd = cliInput.trim();
    const parts = rawCmd.split(/\s+/);
    const cmd = parts[0].toLowerCase();
    const lower = rawCmd.toLowerCase();
    const prompt = getCiscoPrompt(node);
    setCliInput("");
    setCmdCursor(-1);
    setCmdDraft("");

    // Simpan ke daftar histori perintah agar bisa diulang pakai tombol Panah Atas (ArrowUp)
    setCliCommands((prev) => ({
      ...prev,
      [node.id]: [...(prev[node.id] || []), rawCmd],
    }));

    const appendCli = (lines: string[]) => {
      setCliHistory((prev) => ({
        ...prev,
        [node.id]: [...(prev[node.id] || []), `${prompt} ${rawCmd}`, ...lines],
      }));
    };

    // Histori CLI tidak dihapus agar dosen tetap dapat meninjau seluruh riwayat perintah mahasiswa
    if (cmd === "clear" || cmd === "cls") {
      appendCli(["--- (Histori CLI tidak dihapus agar tetap tercatat untuk penilaian dosen) ---"]);
      return;
    }

    // Hilangkan help / /help sesuai permintaan
    if (cmd === "help" || cmd === "/help" || cmd === "?") {
      appendCli(["% Invalid input detected at '^' marker."]);
      return;
    }

    // PC / Laptop / Ponsel / Server Terminal
    if (node.type !== "router") {
      if (cmd === "ping" && parts[1]) {
        runPingTest(node.id, parts[1]);
        return;
      }
      if (lower === "ipconfig /renew" && node.type !== "server") {
        if (isReadOnly) {
          appendCli(["Mode lihat saja (read-only)."]);
          return;
        }
        const lease = requestDhcpLease({ nodes, links }, node.id);
        updateConfigNode({
          ipMode: "dhcp",
          ip: lease.ip,
          mask: lease.mask,
          gateway: lease.gateway,
          dns: lease.dns,
        });
        setDhcpStatusMsg(lease.message);
        appendCli([
          lease.message,
          `IPv4 Address. . . : ${lease.ip}`,
          `Subnet Mask . . . : ${lease.mask}`,
          `Default Gateway . : ${lease.gateway || "(belum diatur)"}`,
          `DNS Server. . . . : ${lease.dns || "(belum diatur)"}`,
        ]);
        return;
      }
      if (lower === "ipconfig /release" && node.type !== "server") {
        if (isReadOnly) {
          appendCli(["Mode lihat saja (read-only)."]);
          return;
        }
        updateConfigNode({ ipMode: "dhcp", ip: "", gateway: "", dns: "" });
        setDhcpStatusMsg("IP Address DHCP dilepas (released).");
        appendCli(["IP Address released (0.0.0.0)."]);
        return;
      }
      if (cmd === "ipconfig") {
        appendCli([
          `Host Name . . . . : ${node.label}`,
          `IP Mode . . . . . : ${(node.ipMode || "static").toUpperCase()}`,
          `IPv4 Address. . . : ${node.ip || "(belum diatur)"}`,
          `Subnet Mask . . . : ${node.mask || "-"}`,
          `Default Gateway . : ${node.gateway || "(belum diatur)"}`,
          `DNS Server. . . . : ${node.dns || "(belum diatur)"}`,
        ]);
        return;
      }
      appendCli([`'${rawCmd}' is not recognized as an internal or external command.`]);
      return;
    }

    // ROUTER: CISCO IOS CLI STATE MACHINE
    const st = getCiscoState(node.id);
    const setSt = (next: CiscoCliState) =>
      setCiscoStates((prev) => ({ ...prev, [node.id]: next }));

    // Mode 1: User EXEC (Router>)
    if (st.mode === "user") {
      if (cmd === "enable" || cmd === "en") {
        setSt({ mode: "priv", iface: null });
        appendCli([]);
        return;
      }
      if (cmd === "ping" && parts[1]) {
        runPingTest(node.id, parts[1]);
        return;
      }
      if (lower.startsWith("show ip int") || lower.startsWith("sh ip int")) {
        const rows = (node.interfaces || []).map(
          (i) =>
            `${i.name.padEnd(10)} ${(i.ip || "unassigned").padEnd(16)} ${
              i.up ? "up / up" : "administratively down"
            }`
        );
        appendCli(["Interface  IP-Address       Status", ...rows]);
        return;
      }
      appendCli(["% Invalid input detected at '^' marker."]);
      return;
    }

    // Mode 2: Privileged EXEC (Router#)
    if (st.mode === "priv") {
      if (lower === "configure terminal" || lower === "conf t" || lower === "config t") {
        setSt({ mode: "config", iface: null });
        appendCli(["Enter configuration commands, one per line. End with CNTL/Z."]);
        return;
      }
      if (cmd === "disable" || cmd === "exit") {
        setSt({ mode: "user", iface: null });
        appendCli([]);
        return;
      }
      if (cmd === "ping" && parts[1]) {
        runPingTest(node.id, parts[1]);
        return;
      }
      if (cmd === "write" || cmd === "wr" || lower === "copy running-config startup-config") {
        appendCli(["Building configuration...", "[OK]"]);
        return;
      }
      if (lower.startsWith("show ip int") || lower.startsWith("sh ip int")) {
        const rows = (node.interfaces || []).map(
          (i) =>
            `${i.name.padEnd(10)} ${(i.ip || "unassigned").padEnd(16)} ${
              i.up ? "up / up" : "administratively down"
            }`
        );
        appendCli(["Interface  IP-Address       Status", ...rows]);
        return;
      }
      if (lower === "show running-config" || lower === "sh run") {
        const lines = [`hostname ${node.label}`, "!"];
        (node.dhcpExcluded || []).forEach((ex) => {
          lines.push(
            ex.end && ex.end !== ex.start
              ? `ip dhcp excluded-address ${ex.start} ${ex.end}`
              : `ip dhcp excluded-address ${ex.start}`
          );
        });
        (node.dhcpPools || []).forEach((p) => {
          lines.push("!");
          lines.push(`ip dhcp pool ${p.name}`);
          if (p.network) lines.push(` network ${p.network} ${p.mask}`);
          if (p.defaultRouter) lines.push(` default-router ${p.defaultRouter}`);
          if (p.dnsServer) lines.push(` dns-server ${p.dnsServer}`);
        });
        lines.push("!");
        (node.interfaces || []).forEach((i) => {
          lines.push(`interface FastEthernet${i.name.replace("fa", "")}`);
          lines.push(i.ip ? ` ip address ${i.ip} ${i.mask}` : " no ip address");
          lines.push(i.up ? " no shutdown" : " shutdown");
          lines.push("!");
        });
        appendCli(lines);
        return;
      }
      if (lower === "show ip dhcp pool" || lower === "sh ip dhcp pool") {
        const pools = node.dhcpPools || [];
        if (pools.length === 0) {
          appendCli(["(Belum ada DHCP pool yang dikonfigurasi)"]);
        } else {
          const lines: string[] = [];
          pools.forEach((p) => {
            lines.push(`Pool ${p.name} :`);
            lines.push(`  Network        : ${p.network || "-"} ${p.mask || ""}`);
            lines.push(`  Default-Router : ${p.defaultRouter || "-"}`);
            if (p.dnsServer) lines.push(`  DNS-Server     : ${p.dnsServer}`);
          });
          appendCli(lines);
        }
        return;
      }
      if (lower === "show ip dhcp binding" || lower === "sh ip dhcp binding") {
        const leased = nodes.filter(
          (n) => n.ipMode === "dhcp" && isValidIpv4(n.ip) && !n.ip.startsWith("169.254.")
        );
        if (leased.length === 0) {
          appendCli(["IP address       Client-Name      Type", "(Belum ada client DHCP aktif)"]);
        } else {
          appendCli([
            "IP address       Client-Name      Type",
            ...leased.map((c) => `${c.ip.padEnd(17)}${c.label.padEnd(17)}Automatic`),
          ]);
        }
        return;
      }
      appendCli(["% Invalid input detected at '^' marker."]);
      return;
    }

    // Mode 3: Global Configuration (Router(config)#)
    if (st.mode === "config") {
      if (cmd === "exit" || cmd === "end") {
        setSt({ mode: "priv", iface: null, poolName: null });
        appendCli([]);
        return;
      }
      if (cmd === "hostname" && parts[1]) {
        if (!isReadOnly) updateConfigNode({ label: parts[1] });
        appendCli([]);
        return;
      }
      // Cisco IOS: ip dhcp pool <name>
      if (
        parts[0]?.toLowerCase() === "ip" &&
        parts[1]?.toLowerCase() === "dhcp" &&
        parts[2]?.toLowerCase() === "pool" &&
        parts[3]
      ) {
        if (isReadOnly) {
          appendCli(["% Read-only mode."]);
          return;
        }
        const poolName = parts[3];
        const existingPools = node.dhcpPools || [];
        if (!existingPools.some((p) => p.name === poolName)) {
          updateConfigNode({
            dhcpPools: [
              ...existingPools,
              { name: poolName, network: "", mask: "255.255.255.0", defaultRouter: "", dnsServer: "" },
            ],
          });
        }
        setSt({ mode: "dhcp-config", iface: null, poolName });
        appendCli([]);
        return;
      }
      // Cisco IOS: no ip dhcp pool <name>
      if (
        parts[0]?.toLowerCase() === "no" &&
        parts[1]?.toLowerCase() === "ip" &&
        parts[2]?.toLowerCase() === "dhcp" &&
        parts[3]?.toLowerCase() === "pool" &&
        parts[4]
      ) {
        if (!isReadOnly) {
          updateConfigNode({
            dhcpPools: (node.dhcpPools || []).filter((p) => p.name !== parts[4]),
          });
        }
        appendCli([]);
        return;
      }
      // Cisco IOS: ip dhcp excluded-address <low-ip> [high-ip]
      if (
        parts[0]?.toLowerCase() === "ip" &&
        parts[1]?.toLowerCase() === "dhcp" &&
        parts[2]?.toLowerCase().startsWith("excluded") &&
        parts[3]
      ) {
        if (isReadOnly) {
          appendCli(["% Read-only mode."]);
          return;
        }
        const startIp = parts[3];
        const endIp = parts[4] || startIp;
        if (!isValidIpv4(startIp) || !isValidIpv4(endIp)) {
          appendCli(["% Invalid IP address."]);
          return;
        }
        updateConfigNode({
          dhcpExcluded: [...(node.dhcpExcluded || []), { start: startIp, end: endIp }],
        });
        appendCli([]);
        return;
      }
      // Cisco IOS: no ip dhcp excluded-address <low-ip> [high-ip]
      if (
        parts[0]?.toLowerCase() === "no" &&
        parts[1]?.toLowerCase() === "ip" &&
        parts[2]?.toLowerCase() === "dhcp" &&
        parts[3]?.toLowerCase().startsWith("excluded") &&
        parts[4]
      ) {
        if (!isReadOnly) {
          const startIp = parts[4];
          const endIp = parts[5] || startIp;
          updateConfigNode({
            dhcpExcluded: (node.dhcpExcluded || []).filter(
              (r) => !(r.start === startIp && r.end === endIp)
            ),
          });
        }
        appendCli([]);
        return;
      }
      if ((cmd === "interface" || cmd === "int") && parts[1]) {
        const normalized = parts[1].toLowerCase().replace(/^fastethernet/, "fa");
        const found = (node.interfaces || []).find((i) => i.name === normalized);
        if (!found) {
          appendCli(["% Invalid interface type and number"]);
        } else {
          setSt({ mode: "config-if", iface: found.name, poolName: null });
          appendCli([]);
        }
        return;
      }
      if (lower.startsWith("do show ip int") || lower.startsWith("do sh ip int")) {
        const rows = (node.interfaces || []).map(
          (i) =>
            `${i.name.padEnd(10)} ${(i.ip || "unassigned").padEnd(16)} ${
              i.up ? "up / up" : "administratively down"
            }`
        );
        appendCli(["Interface  IP-Address       Status", ...rows]);
        return;
      }
      if (lower === "do show ip dhcp pool" || lower === "do sh ip dhcp pool") {
        const pools = node.dhcpPools || [];
        appendCli(
          pools.length === 0
            ? ["(Belum ada DHCP pool yang dikonfigurasi)"]
            : pools.map(
                (p) =>
                  `Pool ${p.name}: network ${p.network || "-"} ${p.mask || ""} | gw ${
                    p.defaultRouter || "-"
                  }`
              )
        );
        return;
      }
      appendCli(["% Invalid input detected at '^' marker."]);
      return;
    }

    // Mode 4: DHCP Pool Configuration (Router(dhcp-config)#)
    if (st.mode === "dhcp-config") {
      if (cmd === "exit") {
        setSt({ mode: "config", iface: null, poolName: null });
        appendCli([]);
        return;
      }
      if (cmd === "end") {
        setSt({ mode: "priv", iface: null, poolName: null });
        appendCli([]);
        return;
      }
      const poolName = st.poolName;
      const updatePool = (patch: Partial<{ network: string; mask: string; defaultRouter: string; dnsServer: string }>) => {
        if (isReadOnly || !poolName) return;
        const pools = node.dhcpPools || [];
        const exists = pools.some((p) => p.name === poolName);
        const nextPools = exists
          ? pools.map((p) => (p.name === poolName ? { ...p, ...patch } : p))
          : [
              ...pools,
              {
                name: poolName,
                network: "",
                mask: "255.255.255.0",
                defaultRouter: "",
                dnsServer: "",
                ...patch,
              },
            ];
        updateConfigNode({ dhcpPools: nextPools });
      };

      if ((cmd === "network" || cmd === "net") && parts[1] && parts[2]) {
        if (!isValidIpv4(parts[1]) || !isValidIpv4(parts[2])) {
          appendCli(["% Bad IP address or subnet mask."]);
          return;
        }
        updatePool({ network: parts[1], mask: parts[2] });
        appendCli([]);
        return;
      }
      if ((cmd === "default-router" || cmd.startsWith("default-r")) && parts[1]) {
        if (!isValidIpv4(parts[1])) {
          appendCli(["% Bad IP address."]);
          return;
        }
        updatePool({ defaultRouter: parts[1] });
        appendCli([]);
        return;
      }
      if ((cmd === "dns-server" || cmd.startsWith("dns-s")) && parts[1]) {
        if (!isValidIpv4(parts[1])) {
          appendCli(["% Bad IP address."]);
          return;
        }
        updatePool({ dnsServer: parts[1] });
        appendCli([]);
        return;
      }
      appendCli(["% Invalid input detected at '^' marker."]);
      return;
    }

    // Mode 4: Interface Configuration (Router(config-if)#)
    if (st.mode === "config-if") {
      if (cmd === "exit") {
        setSt({ mode: "config", iface: null });
        appendCli([]);
        return;
      }
      if (cmd === "end") {
        setSt({ mode: "priv", iface: null });
        appendCli([]);
        return;
      }
      if (
        (lower.startsWith("ip address ") || lower.startsWith("ip add ")) &&
        parts[2] &&
        parts[3]
      ) {
        if (isReadOnly) {
          appendCli(["% Read-only mode."]);
          return;
        }
        if (!isValidIpv4(parts[2]) || !isValidIpv4(parts[3])) {
          appendCli(["% Bad IP address or subnet mask."]);
          return;
        }
        if (st.iface) {
          updateRouterInterface(st.iface, { ip: parts[2], mask: parts[3] });
        }
        appendCli([]);
        return;
      }
      if (lower === "no shutdown" || lower === "no sh") {
        if (!isReadOnly && st.iface) {
          updateRouterInterface(st.iface, { up: true });
        }
        appendCli([
          `%LINK-5-CHANGED: Interface FastEthernet${(st.iface || "").replace(
            "fa",
            ""
          )}, changed state to up`,
        ]);
        return;
      }
      if (lower === "shutdown" || lower === "sh") {
        if (!isReadOnly && st.iface) {
          updateRouterInterface(st.iface, { up: false });
        }
        appendCli([
          `%LINK-5-CHANGED: Interface FastEthernet${(st.iface || "").replace(
            "fa",
            ""
          )}, changed state to administratively down`,
        ]);
        return;
      }
      appendCli(["% Invalid input detected at '^' marker."]);
    }
  }

  const configNode = nodes.find((n) => n.id === configNodeId) || null;
  const isClientEndDevice =
    configNode?.type === "pc" ||
    configNode?.type === "laptop" ||
    configNode?.type === "phone";

  const minsLeft = Math.floor(secondsLeft / 60);
  const secsLeft = secondsLeft % 60;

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
              Praktikum Simulasi Jaringan ·{" "}
              {hasTimeLimit ? `${assessment.duration_minutes} Menit` : "Tanpa Batas Waktu"}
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
                Praktikum dikerjakan dalam <strong>Mode Layar Penuh</strong>. Untuk keluar
                layar penuh gunakan tombol <strong>Ctrl + Esc</strong>.
              </li>
              <li>
                <strong>Double-klik / double-tap</strong> perangkat untuk membuka konfigurasi
                atau CLI Cisco IOS.
              </li>
              <li>
                Pekerjaan <strong>tersimpan otomatis setiap 30 detik</strong> dan tersedia tombol{" "}
                <strong>Simpan (Save)</strong> manual.
              </li>
            </ul>
          </div>

          {requireCamera && (
            <CameraProctorWidget
              active={false}
              compact={false}
              referenceEmbedding={profile.face_embedding}
              referenceSamples={profile.face_training_samples}
              onCameraReadyChange={(ready, statusMsg) => {
                setCameraReady(ready);
                setCameraStatusLabel(statusMsg || "");
              }}
            />
          )}

          {requireRemoteCheck && (
            <RemoteCheckBanner
              onStatusChange={(remote) => setIsRemoteBlocked(remote)}
            />
          )}

          <button
            type="button"
            disabled={(requireRemoteCheck && isRemoteBlocked) || (requireCamera && !cameraReady)}
            onClick={handleStartLab}
            className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
          >
            {requireCamera && !cameraReady ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : requireRemoteCheck && isRemoteBlocked ? (
              <ShieldAlert className="w-4 h-4" />
            ) : (
              <Maximize2 className="w-4 h-4" />
            )}
            {requireRemoteCheck && isRemoteBlocked
              ? "Selesaikan Verifikasi Geser CDP di Atas"
              : requireCamera && !cameraReady
              ? cameraStatusLabel || "Memproses Data Training Wajah..."
              : "Masuk Layar Penuh & Mulai Praktikum"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-[calc(100vh-2rem)] min-h-[600px] bg-slate-100 rounded-2xl border border-slate-200 overflow-hidden relative">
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
      <div className="bg-slate-900 text-white px-3 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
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
                ? `Tersimpan: ${new Date(lastSavedAt).toLocaleTimeString("id-ID")}`
                : "Auto-save 30 dtk"}{" "}
              · Ctrl+Esc keluar layar penuh
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Timer Praktikum Jaringan (atau badge Tanpa Batas Waktu) */}
          {mode === "student" && !submitted && (
            hasTimeLimit ? (
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold font-mono ${
                  secondsLeft < 300
                    ? "bg-red-600 text-white"
                    : "bg-indigo-500/25 text-indigo-200"
                }`}
              >
                <Clock className="w-3.5 h-3.5" />
                {String(minsLeft).padStart(2, "0")}:{String(secsLeft).padStart(2, "0")}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-emerald-500/20 text-emerald-200">
                <Clock className="w-3.5 h-3.5" />
                Tanpa Batas Waktu
              </span>
            )
          )}

          {mode === "student" && (
            <span
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold ${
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
                  onClick={() => setShowSubmitModal(true)}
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

          {/* Tombol Lihat Semua Histori CLI (khusus Review Dosen & Mahasiswa yang sudah submit) */}
          {(mode === "review" || submitted) && (
            <button
              type="button"
              onClick={() => setShowCliReviewModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-emerald-300 text-xs font-semibold cursor-pointer"
              title="Lihat seluruh histori CLI yang dikerjakan mahasiswa"
            >
              <Terminal className="w-3.5 h-3.5" />
              Histori CLI
            </button>
          )}

          {submitted && mode === "student" && (
            <span className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 text-xs font-bold">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Terkumpul
              {initialSubmission?.grade !== null &&
                initialSubmission?.grade !== undefined &&
                ` · Nilai: ${initialSubmission.grade}`}
            </span>
          )}
        </div>
      </div>

      {/* MODAL KONFIRMASI PENGUMPULAN (IN-PAGE AGAR TIDAK MEMICU BLUR FULLSCREEN) */}
      {showSubmitModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                <Send className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900">Kumpulkan Praktikum Jaringan?</h3>
                <p className="text-xs text-slate-600 mt-1">
                  Setelah dikumpulkan, lembar kerja akan dikunci permanen. Anda hanya dapat
                  melihat pekerjaan yang sudah dikumpulkan dan tidak dapat mengubah atau
                  mengumpulkan ulang.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowSubmitModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => saveProgress("submitted", false)}
                disabled={submitting}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Ya, Kumpulkan Sekarang
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL RINGKASAN SELURUH HISTORI CLI MAHASISWA */}
      {showCliReviewModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-3xl w-full max-h-[85vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-900 text-white shrink-0">
              <div className="flex items-center gap-2">
                <Terminal className="w-4 h-4 text-emerald-400" />
                <div>
                  <h3 className="font-bold text-sm">
                    Histori CLI {mode === "review" ? `— ${reviewStudentName || "Mahasiswa"}` : ""}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Seluruh perintah CLI tersimpan permanen dan tidak terhapus.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowCliReviewModal(false)}
                className="p-1.5 rounded-lg text-slate-300 hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-slate-50">
              {Object.entries(cliHistory).filter(([, lines]) => lines && lines.length > 0)
                .length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500 bg-white rounded-xl border border-slate-200">
                  Belum ada histori perintah CLI yang tercatat pada praktikum ini.
                </div>
              ) : (
                Object.entries(cliHistory)
                  .filter(([, lines]) => lines && lines.length > 0)
                  .map(([nodeId, lines]) => {
                    const nd = nodes.find((n) => n.id === nodeId);
                    const cmdCount = (cliCommands[nodeId] || []).length;
                    return (
                      <div
                        key={nodeId}
                        className="rounded-xl border border-slate-800 bg-slate-950 overflow-hidden"
                      >
                        <div className="px-3.5 py-2 bg-slate-900 border-b border-slate-800 flex items-center justify-between text-xs">
                          <span className="font-bold text-emerald-300 flex items-center gap-1.5">
                            <Terminal className="w-3.5 h-3.5" />
                            {nd ? `${nd.label} (${nd.type.toUpperCase()})` : nodeId}
                          </span>
                          <span className="text-[11px] text-slate-400">
                            {cmdCount > 0 ? `${cmdCount} perintah · ` : ""}
                            {lines.length} baris
                          </span>
                        </div>
                        <div className="p-3.5 font-mono text-[11px] text-emerald-400 space-y-0.5 max-h-72 overflow-y-auto">
                          {lines.map((line, idxLine) => (
                            <p key={idxLine} className="whitespace-pre-wrap break-words">
                              {line}
                            </p>
                          ))}
                        </div>
                      </div>
                    );
                  })
              )}
            </div>
          </div>
        </div>
      )}

      {/* OVERLAY PENUTUP & PAUSE OTOMATIS KETIKA KAMERA OFF / TERTUTUP */}
      {cameraPaused && (
        <div className="fixed inset-0 z-50 bg-slate-950/95 backdrop-blur-md flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white rounded-2xl p-6 text-center space-y-4 shadow-2xl border-2 border-red-500">
            <div className="w-14 h-14 rounded-2xl bg-red-100 text-red-600 flex items-center justify-center mx-auto">
              <ShieldAlert className="w-8 h-8" />
            </div>
            <h2 className="text-xl font-bold text-red-700">
              Praktikum Tertutup &amp; Ter-Pause (Kamera OFF)
            </h2>
            <p className="text-sm text-slate-700">
              {cameraPauseReason ||
                "Kamera nonaktif atau tertutup. Lembar praktikum ditutup dan timer dijeda hingga kamera aktif kembali."}
            </p>
            <button
              type="button"
              onClick={async () => {
                try {
                  await ensureCameraStream();
                  setCameraPaused(false);
                  setCameraPauseReason("");
                } catch {
                  alert("Gagal mengaktifkan kamera. Pastikan izin kamera di browser aktif.");
                }
              }}
              className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm cursor-pointer"
            >
              Aktifkan Kamera &amp; Lanjutkan Praktikum
            </button>
          </div>
        </div>
      )}

      {/* KAMERA PENGAWAS AI (DETEKSI WAJAH, MENUNDUK & MEMOTRET LAYAR + SCREENSHOT) */}
      {requireCamera && started && !submitted && (
        <CameraProctorWidget
          active={true}
          compact={true}
          referenceEmbedding={profile.face_embedding}
          referenceSamples={profile.face_training_samples}
          onCameraLiveChange={(live, reason) => {
            setCameraPaused(!live);
            setCameraPauseReason(reason || "");
          }}
          onViolation={(
            event: ProctorEvent,
            detail: string,
            snapshots?: { webcam_snapshot?: string; screen_snapshot?: string }
          ) => {
            const nextCount = switchCountRef.current + 1;
            const snapCount = activityLogsRef.current.filter(
              (l) => l.webcam_snapshot || l.screen_snapshot
            ).length;
            const nextLogs: ActivityLogEntry[] = [
              ...activityLogsRef.current,
              {
                event,
                timestamp: new Date().toISOString(),
                detail,
                ...(snapCount < 12 && snapshots?.webcam_snapshot
                  ? { webcam_snapshot: snapshots.webcam_snapshot }
                  : {}),
                ...(snapCount < 12 && snapshots?.screen_snapshot
                  ? { screen_snapshot: snapshots.screen_snapshot }
                  : {}),
              },
            ];
            switchCountRef.current = nextCount;
            activityLogsRef.current = nextLogs;
            setTabSwitchCount(nextCount);
            setActivityLogs(nextLogs);
            setStatusToast(`⚠️ Pengawas AI: ${detail}`);
            setTimeout(() => setStatusToast(null), 4500);
            sendProctorEvidenceToBackend({
              targetType: "lab",
              assessmentId: assessment.id,
              event,
              detail,
              webcam_snapshot: snapshots?.webcam_snapshot,
              screen_snapshot: snapshots?.screen_snapshot,
            });
          }}
        />
      )}

      {/* BANNER READ-ONLY SETELAH MAHASISWA MENGUMPULKAN */}
      {submitted && mode === "student" && (
        <div className="bg-emerald-50 border-b border-emerald-200 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-900 shrink-0">
          <span className="inline-flex items-center gap-2 font-semibold">
            <Lock className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
            Praktikum sudah dikumpulkan (Mode Lihat Saja). Anda hanya dapat meninjau topologi &amp;
            konfigurasi yang telah dikumpulkan dan tidak dapat mengubah atau mengumpulkan ulang.
          </span>
          <Link
            href={`/courses/${courseId}`}
            className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shrink-0"
          >
            Kembali ke Matakuliah
          </Link>
        </div>
      )}

      {/* TOOLBAR PERANGKAT, KABEL & ZOOM */}
      <div className="bg-white border-b border-slate-200 px-3 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-1.5">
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

        {/* Kontrol Zoom In / Zoom Out */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))))}
            className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
            title="Zoom Out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-mono font-bold text-slate-700 cursor-pointer"
            title="Reset Zoom 100%"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(1.75, Number((z + 0.15).toFixed(2))))}
            className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
            title="Zoom In"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* TOAST STATUS */}
      {statusToast && (
        <div className="bg-slate-800 text-white text-xs font-medium px-4 py-2 text-center shrink-0">
          {statusToast}
        </div>
      )}

      {/* BODY: SIDEBAR SOAL + KANVAS SCROLLABLE & ZOOMABLE + INSPECTOR (DOUBLE CLICK) */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* SIDEBAR KIRI: SOAL & INSTRUKSI DARI DOSEN (TANPA LEGENDA KONEKSI) */}
        {sidebarOpen && (
          <aside className="w-68 bg-white border-r border-slate-200 flex flex-col shrink-0 overflow-hidden">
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
                  "Rancang topologi jaringan, pilih kabel yang tepat, double-klik perangkat untuk konfigurasi/CLI, lalu uji Ping."}
              </div>

              <p className="text-[11px] text-slate-500">
                * <strong>Double-klik / double-tap</strong> perangkat di kanvas untuk membuka
                Config atau CLI.
              </p>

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

        {/* KANVAS TOPOLOGI: SCROLL ATAS-BAWAH & KIRI-KANAN + ZOOM */}
        <div
          ref={scrollContainerRef}
          onClick={() => {
            if (tool === "select") setSelectedNodeId(null);
          }}
          className="flex-1 overflow-auto relative bg-slate-100 select-none"
        >
          <div
            style={{
              width: CANVAS_W * zoom,
              height: CANVAS_H * zoom,
              position: "relative",
            }}
          >
            <div
              ref={canvasSurfaceRef}
              style={{
                width: CANVAS_W,
                height: CANVAS_H,
                transform: `scale(${zoom})`,
                transformOrigin: "0 0",
              }}
              className="relative bg-[radial-gradient(#cbd5e1_1px,transparent_1px)] [background-size:20px_20px]"
            >
              {/* SVG KABEL & ANIMASI PAKET */}
              <svg
                width={CANVAS_W}
                height={CANVAS_H}
                className="absolute inset-0 pointer-events-none"
              >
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

              {/* PERANGKAT (NODES) — TOUCH DRAG + DOUBLE CLICK TO CONFIG */}
              {nodes.map((node) => {
                const isSelected = selectedNodeId === node.id || configNodeId === node.id;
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
                    onPointerDown={(e) => handlePointerDownNode(e, node)}
                    onPointerMove={(e) => handlePointerMoveNode(e, node)}
                    onPointerUp={handlePointerUpNode}
                    onPointerCancel={handlePointerUpNode}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleNodeClick(node);
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      if (tool === "select") {
                        openDeviceConfig(node);
                      }
                    }}
                    className={`absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center cursor-pointer touch-none ${
                      tool === "select" && !isReadOnly
                        ? "cursor-grab active:cursor-grabbing"
                        : ""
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
                <div className="absolute left-12 top-16 pointer-events-none">
                  <div className="bg-white/90 border border-slate-200 rounded-2xl p-6 text-center max-w-sm shadow-xs">
                    <Network className="w-10 h-10 text-indigo-400 mx-auto mb-2" />
                    <p className="font-bold text-slate-800 text-sm">Kanvas Topologi Kosong</p>
                    <p className="text-xs text-slate-500 mt-1">
                      Tambahkan perangkat di toolbar atas, geser untuk mengatur posisi, dan{" "}
                      <strong>double-klik</strong> perangkat untuk membuka Config / CLI.
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* PANEL INSPECTOR KANAN (HANYA TERBUKA SAAT DOUBLE-KLIK / DOUBLE-TAP PERANGKAT) */}
        {configNode && (
          <aside className="w-80 bg-white border-l border-slate-200 flex flex-col shrink-0 overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="font-bold text-slate-900 text-sm truncate">
                  {configNode.label}
                </p>
                <p className="text-[11px] text-slate-500 uppercase">{configNode.type}</p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setInspectorTab("gui")}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                    inspectorTab === "gui"
                      ? "bg-indigo-600 text-white"
                      : "bg-slate-200 text-slate-700"
                  }`}
                >
                  <Sliders className="w-3 h-3" /> Config
                </button>
                {(isClientEndDevice ||
                  configNode.type === "server" ||
                  configNode.type === "router") && (
                  <button
                    type="button"
                    onClick={() => setInspectorTab("cli")}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                      inspectorTab === "cli"
                        ? "bg-slate-900 text-white"
                        : "bg-slate-200 text-slate-700"
                    }`}
                  >
                    <Terminal className="w-3 h-3" /> CLI
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setConfigNodeId(null)}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200 cursor-pointer"
                  title="Tutup Panel Konfigurasi"
                >
                  <X className="w-4 h-4" />
                </button>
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
                    value={configNode.label}
                    onChange={(e) => updateConfigNode({ label: e.target.value })}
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
                            name={`ipmode_${configNode.id}`}
                            disabled={isReadOnly}
                            checked={(configNode.ipMode || "static") === "static"}
                            onChange={() => handleSetIpMode("static")}
                            className="accent-indigo-600"
                          />
                          Statis
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-slate-800">
                          <input
                            type="radio"
                            name={`ipmode_${configNode.id}`}
                            disabled={isReadOnly}
                            checked={configNode.ipMode === "dhcp"}
                            onChange={() => handleSetIpMode("dhcp")}
                            className="accent-indigo-600"
                          />
                          DHCP
                        </label>
                        {configNode.ipMode === "dhcp" && !isReadOnly && (
                          <button
                            type="button"
                            onClick={() => handleSetIpMode("dhcp")}
                            className="ml-auto inline-flex items-center gap-1 px-2 py-1 rounded bg-indigo-50 text-indigo-700 text-[10px] font-semibold cursor-pointer hover:bg-indigo-100"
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
                        disabled={isReadOnly || configNode.ipMode === "dhcp"}
                        value={configNode.ip}
                        onChange={(e) => updateConfigNode({ ip: e.target.value })}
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
                        disabled={isReadOnly || configNode.ipMode === "dhcp"}
                        value={configNode.mask}
                        onChange={(e) => updateConfigNode({ mask: e.target.value })}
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
                        disabled={isReadOnly || configNode.ipMode === "dhcp"}
                        value={configNode.gateway}
                        onChange={(e) => updateConfigNode({ gateway: e.target.value })}
                        placeholder="192.168.1.1"
                        className="w-full px-3 py-1.5 rounded-lg border border-slate-300 font-mono text-xs disabled:bg-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">
                        DNS Server
                      </label>
                      <input
                        type="text"
                        disabled={isReadOnly || configNode.ipMode === "dhcp"}
                        value={configNode.dns || ""}
                        onChange={(e) => updateConfigNode({ dns: e.target.value })}
                        placeholder="8.8.8.8"
                        className="w-full px-3 py-1.5 rounded-lg border border-slate-300 font-mono text-xs disabled:bg-slate-100"
                      />
                    </div>
                  </div>
                )}

                {/* SERVER: IP STATIS + LAYANAN DHCP SERVER */}
                {configNode.type === "server" && (
                  <div className="space-y-3">
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">
                        IPv4 Address Server
                      </label>
                      <input
                        type="text"
                        disabled={isReadOnly}
                        value={configNode.ip}
                        onChange={(e) => updateConfigNode({ ip: e.target.value })}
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
                        value={configNode.mask}
                        onChange={(e) => updateConfigNode({ mask: e.target.value })}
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
                        value={configNode.gateway}
                        onChange={(e) => updateConfigNode({ gateway: e.target.value })}
                        placeholder="192.168.1.1"
                        className="w-full px-3 py-1.5 rounded-lg border border-slate-300 font-mono text-xs disabled:bg-slate-100"
                      />
                    </div>

                    <div className="p-3 rounded-xl bg-indigo-50/70 border border-indigo-200 space-y-2">
                      <label className="inline-flex items-center gap-2 font-bold text-indigo-900 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={isReadOnly}
                          checked={!!configNode.dhcpConfig?.enabled}
                          onChange={(e) =>
                            updateConfigNode({
                              dhcpConfig: {
                                enabled: e.target.checked,
                                startIp: configNode.dhcpConfig?.startIp || "192.168.1.10",
                                mask: configNode.dhcpConfig?.mask || "255.255.255.0",
                                gateway: configNode.dhcpConfig?.gateway || "192.168.1.1",
                              },
                            })
                          }
                          className="accent-indigo-600"
                        />
                        Aktifkan Layanan DHCP Server
                      </label>
                      {configNode.dhcpConfig?.enabled && (
                        <div className="space-y-2 pt-1">
                          <div>
                            <label className="block text-[11px] text-slate-600 mb-0.5">
                              Start IP Address Pool
                            </label>
                            <input
                              type="text"
                              disabled={isReadOnly}
                              value={configNode.dhcpConfig.startIp}
                              onChange={(e) =>
                                updateConfigNode({
                                  dhcpConfig: {
                                    ...configNode.dhcpConfig!,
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
                              value={configNode.dhcpConfig.mask}
                              onChange={(e) =>
                                updateConfigNode({
                                  dhcpConfig: {
                                    ...configNode.dhcpConfig!,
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
                              value={configNode.dhcpConfig.gateway}
                              onChange={(e) =>
                                updateConfigNode({
                                  dhcpConfig: {
                                    ...configNode.dhcpConfig!,
                                    gateway: e.target.value,
                                  },
                                })
                              }
                              className="w-full px-2.5 py-1 rounded-lg border border-slate-300 font-mono text-xs bg-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-slate-600 mb-0.5">
                              DNS Server Pool (Opsional)
                            </label>
                            <input
                              type="text"
                              disabled={isReadOnly}
                              value={configNode.dhcpConfig.dnsServer || ""}
                              onChange={(e) =>
                                updateConfigNode({
                                  dhcpConfig: {
                                    ...configNode.dhcpConfig!,
                                    dnsServer: e.target.value,
                                  },
                                })
                              }
                              placeholder="8.8.8.8"
                              className="w-full px-2.5 py-1 rounded-lg border border-slate-300 font-mono text-xs bg-white"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* ROUTER CONFIG: HANYA UNTUK MENAMBAH SLOT FAST ETHERNET */}
                {configNode.type === "router" && (
                  <div className="space-y-3 pt-1">
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px] space-y-1.5">
                      <p className="font-bold">Setting IP Router Khusus di CLI (Cisco IOS)</p>
                      <p>
                        Tab <strong>Config</strong> hanya untuk menambah slot{" "}
                        <strong>FastEthernet</strong>. Konfigurasi IP dilakukan lewat tab{" "}
                        <strong>CLI</strong>.
                      </p>
                      <button
                        type="button"
                        onClick={() => setInspectorTab("cli")}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 text-white text-[11px] font-semibold cursor-pointer mt-1"
                      >
                        <Terminal className="w-3 h-3" /> Buka CLI Router
                      </button>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <p className="font-bold text-slate-700 uppercase text-[11px]">
                          Slot FastEthernet ({(configNode.interfaces || []).length}/8)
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
                        {(configNode.interfaces || []).map((iface) => (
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

                      {!isReadOnly && (configNode.interfaces || []).length > 2 && (
                        <button
                          type="button"
                          onClick={handleRemoveLastRouterSlot}
                          className="w-full py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 text-[11px] font-semibold cursor-pointer"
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
                  <p className="text-slate-500 italic">
                    Perangkat Layer 2 meneruskan frame secara otomatis ke perangkat yang
                    terhubung dengan kabel yang valid.
                  </p>
                )}
              </div>
            ) : (
              /* TAB TERMINAL / CISCO IOS CLI (TANPA /help) */
              <div className="flex-1 flex flex-col bg-slate-950 text-emerald-400 font-mono text-[11px] overflow-hidden">
                <div
                  ref={cliScrollRef}
                  className="flex-1 overflow-y-auto p-3 space-y-1"
                >
                  <p className="text-slate-500">
                    {configNode.type === "router"
                      ? `Cisco IOS CLI — ${configNode.label}`
                      : `Command Prompt — ${configNode.label}`}
                  </p>
                  {(cliHistory[configNode.id] || []).map((line, i) => (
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
                    {getCiscoPrompt(configNode)}
                  </span>
                  <input
                    type="text"
                    value={cliInput}
                    onChange={(e) => {
                      setCliInput(e.target.value);
                      if (cmdCursor !== -1) setCmdCursor(-1);
                    }}
                    onKeyDown={handleCliKeyDown}
                    placeholder="Ketik perintah (↑/↓ riwayat)..."
                    className="flex-1 bg-transparent text-white placeholder:text-slate-600 focus:outline-none text-xs"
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
