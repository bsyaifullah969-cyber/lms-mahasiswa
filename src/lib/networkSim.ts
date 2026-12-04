import type {
  NetDeviceType,
  NetInterface,
  NetLink,
  NetNode,
  NetworkTopology,
} from "@/types/database";

export function isValidIpv4(ip: string): boolean {
  const parts = ip.trim().split(".");
  if (parts.length !== 4) return false;
  return parts.every((p) => {
    if (!/^\d+$/.test(p)) return false;
    const n = Number(p);
    return n >= 0 && n <= 255;
  });
}

export function ipToInt(ip: string): number {
  const parts = ip.trim().split(".").map(Number);
  return (((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3]) >>> 0;
}

export function intToIp(num: number): string {
  return [
    (num >>> 24) & 255,
    (num >>> 16) & 255,
    (num >>> 8) & 255,
    num & 255,
  ].join(".");
}

export function sameSubnet(ip1: string, ip2: string, mask: string): boolean {
  if (!isValidIpv4(ip1) || !isValidIpv4(ip2) || !isValidIpv4(mask)) return false;
  const m = ipToInt(mask);
  return (ipToInt(ip1) & m) === (ipToInt(ip2) & m);
}

export function isEndDevice(type: NetDeviceType): boolean {
  return type === "pc" || type === "laptop" || type === "phone" || type === "server";
}

/**
 * Validasi kecocokan jenis kabel (Straight, Cross-Over, Wireless) sesuai standar Cisco Packet Tracer:
 * - Wireless: salah satu perangkat harus AP dan pasangannya Laptop / Ponsel / AP
 * - Straight: perangkat berbeda layer (End-device <-> Switch, Switch <-> Router, Switch <-> AP)
 * - Cross-Over: perangkat sejenis / sama layer (End-device <-> End-device, End-device <-> Router, Switch <-> Switch, Router <-> Router)
 */
export function validateCableConnection(
  typeA: NetDeviceType,
  typeB: NetDeviceType,
  cableType: NetLink["cableType"]
): { valid: boolean; reason: string } {
  const pair = [typeA, typeB];

  // Ponsel hanya mendukung Wireless ke AP
  if (pair.includes("phone")) {
    if (cableType === "wireless" && pair.includes("ap")) {
      return { valid: true, reason: "Koneksi Wireless Ponsel ↔ AP valid." };
    }
    return {
      valid: false,
      reason: "Ponsel hanya dapat terhubung menggunakan Wireless ke Access Point (AP).",
    };
  }

  if (cableType === "wireless") {
    const hasAp = pair.includes("ap");
    const other = typeA === "ap" ? typeB : typeA;
    if (hasAp && (other === "laptop" || other === "phone" || other === "ap")) {
      return { valid: true, reason: "Koneksi Wireless valid." };
    }
    return {
      valid: false,
      reason:
        "Koneksi Wireless hanya berlaku antara Access Point (AP) dengan Laptop, Ponsel, atau AP lain.",
    };
  }

  // Kelompok layer untuk kabel tembaga (Straight vs Cross):
  // Group 1 (End-device / Layer 3): pc, laptop, server, router
  // Group 2 (Layer 2 Hub/Switch/AP): switch, ap
  const isGroup2 = (t: NetDeviceType) => t === "switch" || t === "ap";
  const sameGroup = isGroup2(typeA) === isGroup2(typeB);

  if (cableType === "straight") {
    if (!sameGroup) {
      return { valid: true, reason: "Kabel Straight-Through valid (perangkat berbeda layer)." };
    }
    return {
      valid: false,
      reason:
        "Kabel salah! Perangkat sejenis/sama layer (misal PC↔PC, PC↔Router, Switch↔Switch, Router↔Router) harus menggunakan kabel Cross-Over.",
    };
  }

  // Cross-Over
  if (sameGroup) {
    return { valid: true, reason: "Kabel Cross-Over valid (perangkat sejenis/sama layer)." };
  }
  return {
    valid: false,
    reason:
      "Kabel salah! Koneksi perangkat berbeda layer (misal PC/Laptop/Router ↔ Switch) harus menggunakan kabel Straight-Through.",
  };
}

export function getNodeAllIps(
  node: NetNode
): { ip: string; mask: string; up: boolean; port: string }[] {
  if (node.type === "router") {
    return (node.interfaces || []).map((i) => ({
      ip: i.ip,
      mask: i.mask,
      up: i.up,
      port: i.name,
    }));
  }
  if (node.ip && isValidIpv4(node.ip)) {
    return [{ ip: node.ip, mask: node.mask || "255.255.255.0", up: true, port: "eth0" }];
  }
  return [];
}

/**
 * Simulasi permintaan IP secara DHCP (DORA) dari PC / Laptop / Ponsel:
 * Menelusuri jaringan Layer 2 (Switch/AP) yang kabelnya valid untuk mencari:
 * 1. Server dengan Layanan DHCP aktif
 * 2. Router dengan konfigurasi Cisco IOS `ip dhcp pool` (mengikuti `ip dhcp excluded-address`)
 * 3. Fallback: Router dengan interface aktif (UP) yang terhubung pada segmen tersebut.
 */
export function requestDhcpLease(
  topology: NetworkTopology,
  clientNodeId: string
): {
  success: boolean;
  ip: string;
  mask: string;
  gateway: string;
  dns: string;
  message: string;
} {
  const adj = new Map<string, { neighborId: string; link: NetLink }[]>();
  topology.nodes.forEach((n) => adj.set(n.id, []));

  topology.links.forEach((l) => {
    const a = topology.nodes.find((n) => n.id === l.sourceId);
    const b = topology.nodes.find((n) => n.id === l.targetId);
    if (!a || !b) return;
    if (!validateCableConnection(a.type, b.type, l.cableType).valid) return;
    adj.get(l.sourceId)?.push({ neighborId: l.targetId, link: l });
    adj.get(l.targetId)?.push({ neighborId: l.sourceId, link: l });
  });

  // BFS dalam broadcast domain yang sama (berhenti di router)
  const visited = new Set<string>([clientNodeId]);
  const queue: string[] = [clientNodeId];
  let dhcpServer: NetNode | null = null;
  let connectedRouter: NetNode | null = null;
  let connectedRouterPort: string | null = null;

  while (queue.length > 0) {
    const currId = queue.shift()!;
    const currNode = topology.nodes.find((n) => n.id === currId);
    if (!currNode) continue;

    if (
      currId !== clientNodeId &&
      currNode.type === "server" &&
      currNode.dhcpConfig?.enabled &&
      isValidIpv4(currNode.dhcpConfig.startIp)
    ) {
      dhcpServer = currNode;
      break;
    }

    if (currId !== clientNodeId && currNode.type === "router") {
      if (!connectedRouter) connectedRouter = currNode;
      continue; // jangan menyeberangi router untuk broadcast DHCP
    }

    if (currId !== clientNodeId && isEndDevice(currNode.type)) {
      continue;
    }

    for (const edge of adj.get(currId) || []) {
      const nxt = edge.neighborId;
      if (!visited.has(nxt)) {
        const nxtNode = topology.nodes.find((n) => n.id === nxt);
        if (nxtNode?.type === "router" && !connectedRouter) {
          connectedRouter = nxtNode;
          connectedRouterPort =
            edge.link.sourceId === nxt
              ? edge.link.sourcePort || null
              : edge.link.targetPort || null;
        }
        visited.add(nxt);
        queue.push(nxt);
      }
    }
  }

  // Kumpulkan semua IP yang sudah dipakai di topologi agar tidak bentrok
  const usedIps = new Set<string>();
  topology.nodes.forEach((n) => {
    if (n.id === clientNodeId) return;
    getNodeAllIps(n).forEach((entry) => {
      if (entry.ip) usedIps.add(entry.ip.trim());
    });
  });

  // 1. Prioritas: DHCP Server (perangkat Server dengan layanan DHCP aktif)
  if (dhcpServer && dhcpServer.dhcpConfig) {
    const { startIp, mask, gateway, dnsServer } = dhcpServer.dhcpConfig;
    const validMask = isValidIpv4(mask) ? mask : "255.255.255.0";
    const maskInt = ipToInt(validMask);
    const netInt = (ipToInt(startIp) & maskInt) >>> 0;
    const bcastInt = (netInt | (~maskInt >>> 0)) >>> 0;
    const gwClean = isValidIpv4(gateway) ? gateway.trim() : (dhcpServer.gateway || "").trim();

    const startInt = ipToInt(startIp);
    for (let i = 0; i < 250; i++) {
      const candInt = (startInt + i) >>> 0;
      if (candInt <= netInt || candInt >= bcastInt) continue;
      const candidateIp = intToIp(candInt);
      if (
        !usedIps.has(candidateIp) &&
        candidateIp !== gwClean &&
        candidateIp !== dhcpServer.ip.trim() &&
        sameSubnet(candidateIp, startIp, validMask)
      ) {
        return {
          success: true,
          ip: candidateIp,
          mask: validMask,
          gateway: gwClean,
          dns: dnsServer && isValidIpv4(dnsServer) ? dnsServer.trim() : "",
          message: `DHCP request successful dari ${dhcpServer.label} (${candidateIp}).`,
        };
      }
    }
  }

  // 2. Router dengan Cisco IOS `ip dhcp pool` atau fallback interface aktif
  if (connectedRouter) {
    const activeIfs = (connectedRouter.interfaces || []).filter(
      (i) => i.up && isValidIpv4(i.ip)
    );

    // Cari interface router yang terhubung ke segmen ini (berdasarkan port link jika tersedia)
    const matchedIf = connectedRouterPort
      ? activeIfs.find((i) => i.name === connectedRouterPort) || null
      : null;

    // Cek apakah ada IP lain di broadcast domain ini untuk membantu mencocokkan subnet
    const domainIps: string[] = [];
    visited.forEach((vid) => {
      if (vid === clientNodeId || vid === connectedRouter!.id) return;
      const vn = topology.nodes.find((x) => x.id === vid);
      if (vn && isValidIpv4(vn.ip) && !vn.ip.startsWith("169.254.")) {
        domainIps.push(vn.ip.trim());
      }
    });

    const excludedRanges = connectedRouter.dhcpExcluded || [];
    const isExcludedIp = (candInt: number): boolean => {
      for (const r of excludedRanges) {
        if (!isValidIpv4(r.start)) continue;
        const sInt = ipToInt(r.start);
        const eInt = r.end && isValidIpv4(r.end) ? ipToInt(r.end) : sInt;
        const low = Math.min(sInt, eInt);
        const high = Math.max(sInt, eInt);
        if (candInt >= low && candInt <= high) return true;
      }
      return false;
    };

    const validPools = (connectedRouter.dhcpPools || []).filter(
      (p) => isValidIpv4(p.network) && isValidIpv4(p.mask)
    );

    if (validPools.length > 0) {
      // Pilih pool paling sesuai: (a) cocok dengan interface port router yang terhubung,
      // (b) cocok dengan IP perangkat lain di segmen ini, (c) cocok dengan interface aktif mana pun, (d) pool pertama
      let chosenPool =
        (matchedIf &&
          validPools.find((p) => sameSubnet(matchedIf.ip, p.network, p.mask))) ||
        validPools.find((p) =>
          domainIps.some((dip) => sameSubnet(dip, p.network, p.mask))
        ) ||
        validPools.find((p) =>
          activeIfs.some((iface) => sameSubnet(iface.ip, p.network, p.mask))
        ) ||
        validPools[0];

      if (chosenPool) {
        const maskInt = ipToInt(chosenPool.mask);
        const netInt = (ipToInt(chosenPool.network) & maskInt) >>> 0;
        const bcastInt = (netInt | (~maskInt >>> 0)) >>> 0;
        const gwClean = isValidIpv4(chosenPool.defaultRouter)
          ? chosenPool.defaultRouter.trim()
          : matchedIf?.ip || "";
        const maxHostScan = Math.min(254, Math.max(1, bcastInt - netInt - 1));

        for (let host = 1; host <= maxHostScan; host++) {
          const candInt = (netInt + host) >>> 0;
          if (candInt <= netInt || candInt >= bcastInt) continue;
          if (isExcludedIp(candInt)) continue;
          const candidateIp = intToIp(candInt);
          if (usedIps.has(candidateIp) || candidateIp === gwClean) continue;

          return {
            success: true,
            ip: candidateIp,
            mask: chosenPool.mask,
            gateway: gwClean,
            dns:
              chosenPool.dnsServer && isValidIpv4(chosenPool.dnsServer)
                ? chosenPool.dnsServer.trim()
                : "",
            message: `DHCP request successful dari ${connectedRouter.label} (Pool ${chosenPool.name}: ${candidateIp}).`,
          };
        }
      }
    }

    // Fallback jika Router belum diberi `ip dhcp pool` tapi memiliki interface aktif (UP)
    const fallbackIf =
      matchedIf ||
      activeIfs.find((iface) =>
        domainIps.some((dip) =>
          sameSubnet(dip, iface.ip, isValidIpv4(iface.mask) ? iface.mask : "255.255.255.0")
        )
      ) ||
      activeIfs[0];

    if (fallbackIf) {
      const validMask = isValidIpv4(fallbackIf.mask) ? fallbackIf.mask : "255.255.255.0";
      const maskInt = ipToInt(validMask);
      const baseNet = (ipToInt(fallbackIf.ip) & maskInt) >>> 0;
      const bcastInt = (baseNet | (~maskInt >>> 0)) >>> 0;
      for (let host = 2; host < 240; host++) {
        const candInt = (baseNet + host) >>> 0;
        if (candInt <= baseNet || candInt >= bcastInt) continue;
        if (isExcludedIp(candInt)) continue;
        const candidateIp = intToIp(candInt);
        if (!usedIps.has(candidateIp) && candidateIp !== fallbackIf.ip.trim()) {
          return {
            success: true,
            ip: candidateIp,
            mask: validMask,
            gateway: fallbackIf.ip,
            dns: "",
            message: `DHCP request successful dari ${connectedRouter.label} (${candidateIp}).`,
          };
        }
      }
    }
  }

  // Gagal menemukan DHCP Server -> APIPA 169.254.x.x seperti di Cisco Packet Tracer
  const randA = 10 + Math.floor(Math.random() * 200);
  const randB = 2 + Math.floor(Math.random() * 240);
  return {
    success: false,
    ip: `169.254.${randA}.${randB}`,
    mask: "255.255.0.0",
    gateway: "",
    dns: "",
    message:
      "DHCP Failed. APIPA is being used (169.254.x.x). Pastikan ada Server dengan DHCP aktif atau Router (interface UP / ip dhcp pool) yang terhubung dengan kabel yang benar.",
  };
}

export interface PingResult {
  success: boolean;
  path: string[];
  reason: string;
  lines: string[];
}

export function simulatePing(
  topology: NetworkTopology,
  sourceNodeId: string,
  targetIp: string
): PingResult {
  const cleanTarget = targetIp.trim();
  const source = topology.nodes.find((n) => n.id === sourceNodeId);

  if (!source) {
    return {
      success: false,
      path: [],
      reason: "Perangkat sumber tidak ditemukan.",
      lines: ["Error: Perangkat sumber tidak valid."],
    };
  }

  if (!isValidIpv4(cleanTarget)) {
    return {
      success: false,
      path: [source.id],
      reason: "Format IP tujuan tidak valid.",
      lines: [`Ping request could not find host ${cleanTarget}. Periksa format IPv4.`],
    };
  }

  const srcIps = getNodeAllIps(source).filter((x) => x.up && isValidIpv4(x.ip));
  if (srcIps.length === 0) {
    return {
      success: false,
      path: [source.id],
      reason: "Perangkat sumber belum memiliki IP Address yang aktif.",
      lines: [
        `Pinging ${cleanTarget} with 32 bytes of data:`,
        "PING: transmit failed. General failure (IP Address sumber belum dikonfigurasi).",
      ],
    };
  }

  if (srcIps.some((x) => x.ip === cleanTarget)) {
    return {
      success: true,
      path: [source.id],
      reason: "Ping ke alamat IP lokal sendiri berhasil.",
      lines: [
        `Pinging ${cleanTarget} with 32 bytes of data:`,
        `Reply from ${cleanTarget}: bytes=32 time<1ms TTL=128`,
        `Reply from ${cleanTarget}: bytes=32 time<1ms TTL=128`,
        `Reply from ${cleanTarget}: bytes=32 time<1ms TTL=128`,
        `Packets: Sent = 3, Received = 3, Lost = 0 (0% loss)`,
      ],
    };
  }

  let targetNode: NetNode | null = null;
  let targetIfUp = false;
  for (const n of topology.nodes) {
    const ips = getNodeAllIps(n);
    const hit = ips.find((x) => x.ip === cleanTarget);
    if (hit) {
      targetNode = n;
      targetIfUp = hit.up;
      break;
    }
  }

  if (!targetNode) {
    return {
      success: false,
      path: [source.id],
      reason: `Tidak ada perangkat dengan IP ${cleanTarget} di topologi.`,
      lines: [
        `Pinging ${cleanTarget} with 32 bytes of data:`,
        "Request timed out.",
        "Request timed out.",
        `Packets: Sent = 2, Received = 0, Lost = 2 (100% loss)`,
      ],
    };
  }

  if (!targetIfUp) {
    return {
      success: false,
      path: [source.id],
      reason: `Interface tujuan pada ${targetNode.label} berstatus DOWN (administratively down).`,
      lines: [
        `Pinging ${cleanTarget} with 32 bytes of data:`,
        "Request timed out. (Interface tujuan pada router berstatus DOWN / belum 'no shutdown' di CLI)",
      ],
    };
  }

  // Bangun adjacency list HANYA dari kabel yang valid (lampu hijau)
  const adj = new Map<string, string[]>();
  topology.nodes.forEach((n) => adj.set(n.id, []));
  topology.links.forEach((l) => {
    const a = topology.nodes.find((n) => n.id === l.sourceId);
    const b = topology.nodes.find((n) => n.id === l.targetId);
    if (!a || !b) return;
    if (!validateCableConnection(a.type, b.type, l.cableType).valid) return;
    adj.get(l.sourceId)?.push(l.targetId);
    adj.get(l.targetId)?.push(l.sourceId);
  });

  const queue: string[][] = [[source.id]];
  const visited = new Set<string>([source.id]);
  let foundPath: string[] | null = null;

  while (queue.length > 0) {
    const path = queue.shift()!;
    const curr = path[path.length - 1];
    if (curr === targetNode.id) {
      foundPath = path;
      break;
    }
    const currNode = topology.nodes.find((n) => n.id === curr);
    if (curr !== source.id && currNode && isEndDevice(currNode.type)) {
      continue;
    }
    for (const nextId of adj.get(curr) || []) {
      if (!visited.has(nextId)) {
        visited.add(nextId);
        queue.push([...path, nextId]);
      }
    }
  }

  if (!foundPath) {
    return {
      success: false,
      path: [source.id],
      reason: `Tidak ada jalur kabel yang valid menghubungkan ${source.label} ke ${targetNode.label} (periksa jenis kabel Straight/Cross/Wireless).`,
      lines: [
        `Pinging ${cleanTarget} with 32 bytes of data:`,
        "Destination host unreachable. (Kabel belum terhubung atau jenis kabel salah — periksa indikator lampu merah)",
      ],
    };
  }

  const srcPrimary = srcIps[0];
  const isSameSubnet = sameSubnet(srcPrimary.ip, cleanTarget, srcPrimary.mask);
  const routersInPath = foundPath
    .slice(1, -1)
    .map((id) => topology.nodes.find((n) => n.id === id))
    .filter((n): n is NetNode => !!n && n.type === "router");

  if (!isSameSubnet) {
    if (isEndDevice(source.type)) {
      if (!source.gateway || !isValidIpv4(source.gateway)) {
        return {
          success: false,
          path: [source.id],
          reason: `Berbeda subnet, tetapi Default Gateway pada ${source.label} belum diatur.`,
          lines: [
            `Pinging ${cleanTarget} with 32 bytes of data:`,
            `Destination host unreachable. (Default Gateway pada ${source.label} kosong/tidak valid)`,
          ],
        };
      }
      if (!sameSubnet(srcPrimary.ip, source.gateway, srcPrimary.mask)) {
        return {
          success: false,
          path: [source.id],
          reason: `Default Gateway (${source.gateway}) tidak satu subnet dengan IP ${source.label} (${srcPrimary.ip}).`,
          lines: [
            `Pinging ${cleanTarget} with 32 bytes of data:`,
            `Destination host unreachable. (Gateway ${source.gateway} tidak satu jaringan dengan ${srcPrimary.ip})`,
          ],
        };
      }
    }

    if (routersInPath.length === 0 && targetNode.type !== "router") {
      return {
        success: false,
        path: foundPath.slice(0, 2),
        reason: `${source.label} dan ${targetNode.label} berbeda subnet tanpa Router penghubung.`,
        lines: [
          `Pinging ${cleanTarget} with 32 bytes of data:`,
          "Request timed out. (Berbeda subnet — dibutuhkan Router untuk routing antar jaringan)",
        ],
      };
    }

    for (const r of routersInPath) {
      const activeIfs = (r.interfaces || []).filter((i) => i.up && isValidIpv4(i.ip));
      if (activeIfs.length < 2) {
        return {
          success: false,
          path: foundPath.slice(0, foundPath.indexOf(r.id) + 1),
          reason: `Router ${r.label} belum memiliki minimal 2 interface aktif (UP) dengan IP valid di CLI.`,
          lines: [
            `Pinging ${cleanTarget} with 32 bytes of data:`,
            `Request timed out. (Konfigurasi IP & 'no shutdown' pada Router ${r.label} melalui CLI)`,
          ],
        };
      }
    }

    if (isEndDevice(source.type) && routersInPath.length > 0) {
      const firstRouter = routersInPath[0];
      const hasGatewayIp = (firstRouter.interfaces || []).some(
        (i) => i.up && i.ip.trim() === source.gateway.trim()
      );
      if (!hasGatewayIp) {
        return {
          success: false,
          path: foundPath.slice(0, foundPath.indexOf(firstRouter.id) + 1),
          reason: `Gateway ${source.gateway} tidak cocok dengan interface aktif mana pun di Router ${firstRouter.label}.`,
          lines: [
            `Pinging ${cleanTarget} with 32 bytes of data:`,
            `Request timed out. (IP interface aktif di ${firstRouter.label} tidak sesuai Gateway ${source.gateway})`,
          ],
        };
      }
    }

    if (isEndDevice(targetNode.type)) {
      const lastRouter = routersInPath[routersInPath.length - 1];
      if (lastRouter) {
        const targetGwValid =
          targetNode.gateway &&
          (lastRouter.interfaces || []).some(
            (i) => i.up && i.ip.trim() === targetNode!.gateway.trim()
          );
        if (!targetGwValid) {
          return {
            success: false,
            path: foundPath,
            reason: `Paket sampai ke ${targetNode.label}, namun Default Gateway pada ${targetNode.label} (${targetNode.gateway || "kosong"}) salah sehingga balasan tidak bisa kembali.`,
            lines: [
              `Pinging ${cleanTarget} with 32 bytes of data:`,
              `Request timed out. (Periksa Default Gateway pada perangkat tujuan ${targetNode.label})`,
            ],
          };
        }
      }
    }
  }

  const hops = Math.max(1, foundPath.length - 1);
  const ttl = Math.max(64, 128 - routersInPath.length);
  const ms = hops * 2;

  return {
    success: true,
    path: foundPath,
    reason: `Koneksi berhasil (${hops} hop${routersInPath.length > 0 ? `, via ${routersInPath.map((r) => r.label).join(" -> ")}` : ", satu subnet"}).`,
    lines: [
      `Pinging ${cleanTarget} with 32 bytes of data:`,
      `Reply from ${cleanTarget}: bytes=32 time=${ms}ms TTL=${ttl}`,
      `Reply from ${cleanTarget}: bytes=32 time=${ms + 1}ms TTL=${ttl}`,
      `Reply from ${cleanTarget}: bytes=32 time=${ms}ms TTL=${ttl}`,
      `Packets: Sent = 3, Received = 3, Lost = 0 (0% loss)`,
    ],
  };
}

export function createDefaultRouterInterfaces(): NetInterface[] {
  return [
    { name: "fa0/0", ip: "", mask: "255.255.255.0", up: false },
    { name: "fa0/1", ip: "", mask: "255.255.255.0", up: false },
  ];
}
