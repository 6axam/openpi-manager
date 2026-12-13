import { q } from '../shell';
import type { Connection } from '../ssh/connection';

export interface NetInterface {
  name: string;
  state: string;
  mac: string;
  addresses: { family: 'inet' | 'inet6'; address: string; prefix: number }[];
  rxBytes: number;
  txBytes: number;
}

export interface WifiInfo {
  ssid: string;
  signal: number | null;
  frequency: string;
}

export interface WifiNetwork {
  ssid: string;
  signal: number;
  security: string;
  inUse: boolean;
}

interface IpJson {
  ifname: string;
  operstate: string;
  address?: string;
  addr_info?: { family: 'inet' | 'inet6'; local: string; prefixlen: number }[];
  stats64?: { rx?: { bytes: number }; tx?: { bytes: number } };
}

export async function listInterfaces(conn: Connection): Promise<NetInterface[]> {
  const out = await conn.text('ip -j -s addr 2>/dev/null || ip -j addr', { tag: 'net.ifaces' });
  let data: IpJson[] = [];
  try {
    data = JSON.parse(out);
  } catch {
    return [];
  }
  return data
    .filter((i) => !/^(veth|br-)/.test(i.ifname))
    .map((i) => ({
      name: i.ifname,
      state: i.operstate,
      mac: i.address ?? '',
      addresses: (i.addr_info ?? []).map((a) => ({ family: a.family, address: a.local, prefix: a.prefixlen })),
      rxBytes: i.stats64?.rx?.bytes ?? 0,
      txBytes: i.stats64?.tx?.bytes ?? 0,
    }));
}

export async function networkSummary(conn: Connection): Promise<{ gateway: string; dns: string[]; publicHint: string }> {
  const out = await conn.text(
    "echo \"gw=$(ip route show default 2>/dev/null | awk '{print $3; exit}')\"; echo \"dns=$(grep -E '^nameserver' /etc/resolv.conf | awk '{print $2}' | tr '\\n' ' ')\"",
    { tag: 'net.summary' }
  );
  const gw = out.match(/gw=(.*)/)?.[1]?.trim() ?? '';
  const dns = (out.match(/dns=(.*)/)?.[1] ?? '').trim().split(/\s+/).filter(Boolean);
  return { gateway: gw, dns, publicHint: '' };
}

export async function wifiInfo(conn: Connection): Promise<WifiInfo | null> {
  const out = await conn.text(
    "ssid=$(iwgetid -r 2>/dev/null || nmcli -t -f active,ssid dev wifi 2>/dev/null | grep '^yes' | cut -d: -f2); [ -n \"$ssid\" ] || exit 0; echo \"ssid=$ssid\"; echo \"signal=$(awk 'NR==3{print int($3)}' /proc/net/wireless)\"; echo \"freq=$(iwgetid -f -r 2>/dev/null)\"",
    { tag: 'net.wifi', check: false }
  );
  const ssid = out.match(/ssid=(.*)/)?.[1]?.trim();
  if (!ssid) return null;
  const sig = Number(out.match(/signal=(-?\d+)/)?.[1]);
  return { ssid, signal: Number.isFinite(sig) ? sig : null, frequency: out.match(/freq=(.*)/)?.[1]?.trim() ?? '' };
}

/** Split nmcli terse output, where ':' inside a field is escaped as '\\:'. */
export function splitNmcli(line: string): string[] {
  const parts: string[] = [];
  let cur = '';
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '\\' && i + 1 < line.length) {
      cur += line[++i];
    } else if (c === ':') {
      parts.push(cur);
      cur = '';
    } else cur += c;
  }
  parts.push(cur);
  return parts;
}

/** Scan with NetworkManager (Raspberry Pi OS Bookworm and newer). */
export async function scanWifi(conn: Connection): Promise<WifiNetwork[]> {
  const r = await conn.run('nmcli -t -f IN-USE,SSID,SIGNAL,SECURITY dev wifi list --rescan yes', {
    tag: 'net.scan',
    timeoutMs: 45000,
    check: false,
  });
  if (r.code !== 0) {
    if (/not found/.test(r.output)) throw new Error('NetworkManager (nmcli) is not available on this device.');
    throw new Error(r.output.trim() || 'Wi-Fi scan failed');
  }
  const seen = new Map<string, WifiNetwork>();
  for (const line of r.output.split('\n')) {
    // nmcli escapes ':' in fields as '\:'
    const parts = splitNmcli(line);
    if (parts.length < 4 || !parts[1]) continue;
    const n: WifiNetwork = { inUse: parts[0] === '*', ssid: parts[1], signal: Number(parts[2]) || 0, security: parts[3] };
    const prev = seen.get(n.ssid);
    if (!prev || n.signal > prev.signal || n.inUse) seen.set(n.ssid, { ...n, inUse: n.inUse || !!prev?.inUse });
  }
  return [...seen.values()].sort((a, b) => Number(b.inUse) - Number(a.inUse) || b.signal - a.signal);
}

export async function connectWifi(conn: Connection, ssid: string, password: string) {
  const cmd = password ? `nmcli dev wifi connect ${q(ssid)} password ${q(password)}` : `nmcli dev wifi connect ${q(ssid)}`;
  await conn.run(cmd, { sudo: true, tag: 'net.connect', timeoutMs: 60000 });
}

export async function ping(conn: Connection, host: string, count = 4): Promise<string> {
  return (await conn.run(`ping -c ${count} -W 2 ${q(host)}`, { tag: 'net.ping', timeoutMs: 30000, check: false })).output;
}

export async function listeningPorts(conn: Connection): Promise<string> {
  const r = await conn.run('ss -tulpnH', { sudo: true, tag: 'net.ports', check: false });
  if (r.code === 0) return r.output;
  return (await conn.run('ss -tulnH', { tag: 'net.ports', check: false })).output;
}
