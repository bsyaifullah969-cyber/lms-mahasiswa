import type { NetInterface, NetNode, NetworkTopology } from "@/types/database";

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

export function sameSubnet(ip1: string, ip2: string, mask: string): boolean {
  if (!isValidIpv4(ip1) || !isValidIpv4(ip2) || !isValidIpv4(mask)) return false;
  const m = ipToInt(mask);
  return (ipToInt(ip1) & m) === (ipToInt(ip2) & m);
}

export function getNodeAllIps(node: NetNode): { ip: string; mask: string; up: boolean; port: string }[] {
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

export interface PingResult {
  success: boolean;
  path: string[];
  reason: string;
  lines: string[];
}

/**
 * Simulasi ICMP Ping antar perangkat dalam topologi jaringan:
 * - Memeriksa validitas IP & Subnet Mask
 * - Menelusuri koneksi kabel (BFS) melalui Switch, AP, dan Router
 * - Jika berbeda subnet, memeriksa Default Gateway dan status UP/DOWN interface Router
 */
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

  // Ping ke diri sendiri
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

  // Cari perangkat tujuan berdasarkan IP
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
        "Request timed out. (Interface tujuan pada router berstatus DOWN / belum 'no shutdown')",
      ],
    };
  }

  // Bangun adjacency list dari links
  const adj = new Map<string, string[]>();
  topology.nodes.forEach((n) => adj.set(n.id, []));
  topology.links.forEach((l) => {
    adj.get(l.sourceId)?.push(l.targetId);
    adj.get(l.targetId)?.push(l.sourceId);
  });

  // BFS mencari jalur terpendek dari source ke targetNode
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
    // Hanya switch, ap, dan router yang bisa meneruskan paket (PC/Server tidak routing)
    if (curr !== source.id && currNode && (currNode.type === "pc" || currNode.type === "server")) {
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
      reason: `Tidak ada jalur kabel yang menghubungkan ${source.label} ke ${targetNode.label}.`,
      lines: [
        `Pinging ${cleanTarget} with 32 bytes of data:`,
        "Destination host unreachable. (Kabel belum terhubung ke tujuan)",
      ],
    };
  }

  // Validasi Layer 3 (Subnet & Routing)
  const srcPrimary = srcIps[0];
  const isSameSubnet = sameSubnet(srcPrimary.ip, cleanTarget, srcPrimary.mask);
  const routersInPath = foundPath
    .slice(1, -1)
    .map((id) => topology.nodes.find((n) => n.id === id))
    .filter((n): n is NetNode => !!n && n.type === "router");

  if (!isSameSubnet) {
    // Berbeda subnet -> wajib lewat minimal 1 router & harus punya Default Gateway yang valid
    if (source.type === "pc" || source.type === "server") {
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

    // Pastikan setiap router di jalur memiliki minimal 2 interface aktif atau interface yang sesuai subnet
    for (const r of routersInPath) {
      const activeIfs = (r.interfaces || []).filter((i) => i.up && isValidIpv4(i.ip));
      if (activeIfs.length < 2) {
        return {
          success: false,
          path: foundPath.slice(0, foundPath.indexOf(r.id) + 1),
          reason: `Router ${r.label} belum memiliki minimal 2 interface aktif (UP) dengan IP valid.`,
          lines: [
            `Pinging ${cleanTarget} with 32 bytes of data:`,
            `Request timed out. (Periksa konfigurasi IP & status 'no shutdown' pada Router ${r.label})`,
          ],
        };
      }
    }

    // Jika melewati router pertama, cek apakah gateway cocok dengan salah satu interface aktif router tersebut
    if ((source.type === "pc" || source.type === "server") && routersInPath.length > 0) {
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

    // Cek juga gateway pada target jika target adalah PC/Server di subnet berbeda
    if (targetNode.type === "pc" || targetNode.type === "server") {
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
    { name: "fa0/2", ip: "", mask: "255.255.255.0", up: false },
  ];
}
