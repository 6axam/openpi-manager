import type { Connection } from '../ssh/connection';

export interface SystemInfo {
  hostname: string;
  model: string;
  os: string;
  kernel: string;
  arch: string;
  cores: number;
  serial: string;
  revision: string;
  memTotalKb: number;
  isRaspberryPi: boolean;
}

export interface CpuSample {
  total: number;
  idle: number;
}

export interface Metrics {
  timestamp: number;
  cpu: CpuSample;
  cores: CpuSample[];
  load: [number, number, number];
  memTotalKb: number;
  memAvailableKb: number;
  swapTotalKb: number;
  swapFreeKb: number;
  tempC: number | null;
  cpuFreqMhz: number | null;
  throttled: number | null;
  uptimeSec: number;
  diskTotalKb: number;
  diskUsedKb: number;
  netRxBytes: number;
  netTxBytes: number;
  ips: string[];
  processes: number;
  voltage: number | null;
}

const SYSINFO_SCRIPT = `
echo "hostname=$(hostname)"
echo "model=$(tr -d '\\0' </proc/device-tree/model 2>/dev/null || grep -m1 'Model' /proc/cpuinfo | cut -d: -f2- | sed 's/^ *//')"
echo "os=$(. /etc/os-release 2>/dev/null && echo "$PRETTY_NAME")"
echo "kernel=$(uname -r)"
echo "arch=$(uname -m)"
echo "cores=$(nproc 2>/dev/null || grep -c ^processor /proc/cpuinfo)"
echo "serial=$(grep -m1 Serial /proc/cpuinfo | awk '{print $3}')"
echo "revision=$(grep -m1 Revision /proc/cpuinfo | awk '{print $3}')"
echo "memtotal=$(awk '/MemTotal/{print $2}' /proc/meminfo)"
`;

function kv(output: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of output.split('\n')) {
    const i = line.indexOf('=');
    if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return out;
}

export async function getSystemInfo(conn: Connection): Promise<SystemInfo> {
  const r = kv(await conn.text(SYSINFO_SCRIPT, { tag: 'system.info' }));
  return {
    hostname: r.hostname ?? '',
    model: r.model || 'Linux device',
    os: r.os ?? '',
    kernel: r.kernel ?? '',
    arch: r.arch ?? '',
    cores: Number(r.cores) || 1,
    serial: r.serial ?? '',
    revision: r.revision ?? '',
    memTotalKb: Number(r.memtotal) || 0,
    isRaspberryPi: /raspberry/i.test(r.model ?? ''),
  };
}

// One round-trip per poll. Sections are separated by @@name markers.
const METRICS_SCRIPT = `
echo @@stat; grep '^cpu' /proc/stat
echo @@load; cat /proc/loadavg
echo @@mem; grep -E '^(MemTotal|MemAvailable|SwapTotal|SwapFree):' /proc/meminfo
echo @@temp; cat /sys/class/thermal/thermal_zone0/temp 2>/dev/null
echo @@freq; cat /sys/devices/system/cpu/cpu0/cpufreq/scaling_cur_freq 2>/dev/null
echo @@throttled; vcgencmd get_throttled 2>/dev/null
echo @@volt; vcgencmd measure_volts core 2>/dev/null
echo @@uptime; cat /proc/uptime
echo @@disk; df -kP / | tail -1
echo @@net; tail -n +3 /proc/net/dev
echo @@ip; hostname -I 2>/dev/null
echo @@procs; ls -d /proc/[0-9]* 2>/dev/null | wc -l
`;

function sections(output: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  let current = '';
  for (const line of output.split('\n')) {
    if (line.startsWith('@@')) {
      current = line.slice(2).trim();
      out[current] = [];
    } else if (current && line.trim()) out[current].push(line.trim());
  }
  return out;
}

function parseCpuLine(line: string): CpuSample {
  const nums = line.split(/\s+/).slice(1).map(Number);
  const idle = (nums[3] ?? 0) + (nums[4] ?? 0); // idle + iowait
  const total = nums.slice(0, 8).reduce((a, b) => a + (b || 0), 0);
  return { total, idle };
}

export function parseMetrics(output: string): Metrics {
  const s = sections(output);
  const stat = s.stat ?? [];
  const mem: Record<string, number> = {};
  for (const l of s.mem ?? []) {
    const [k, v] = l.split(':');
    mem[k] = parseInt(v, 10);
  }
  const load = (s.load?.[0] ?? '0 0 0').split(/\s+/).slice(0, 3).map(Number) as [number, number, number];
  const tempRaw = Number(s.temp?.[0]);
  const freqRaw = Number(s.freq?.[0]);
  const throttledMatch = s.throttled?.[0]?.match(/0x[0-9a-f]+/i);
  const voltMatch = s.volt?.[0]?.match(/([\d.]+)V/);
  const disk = (s.disk?.[0] ?? '').split(/\s+/);
  let rx = 0;
  let tx = 0;
  for (const l of s.net ?? []) {
    const [iface, rest] = l.split(':');
    if (!rest || /^(lo|docker|veth|br-)/.test(iface.trim())) continue;
    const cols = rest.trim().split(/\s+/).map(Number);
    rx += cols[0] || 0;
    tx += cols[8] || 0;
  }
  return {
    timestamp: Date.now(),
    cpu: parseCpuLine(stat.find((l) => l.startsWith('cpu ')) ?? 'cpu 0 0 0 0'),
    cores: stat.filter((l) => /^cpu\d/.test(l)).map(parseCpuLine),
    load,
    memTotalKb: mem.MemTotal ?? 0,
    memAvailableKb: mem.MemAvailable ?? 0,
    swapTotalKb: mem.SwapTotal ?? 0,
    swapFreeKb: mem.SwapFree ?? 0,
    tempC: Number.isFinite(tempRaw) && tempRaw > 0 ? tempRaw / 1000 : null,
    cpuFreqMhz: Number.isFinite(freqRaw) && freqRaw > 0 ? freqRaw / 1000 : null,
    throttled: throttledMatch ? parseInt(throttledMatch[0], 16) : null,
    voltage: voltMatch ? Number(voltMatch[1]) : null,
    uptimeSec: Number((s.uptime?.[0] ?? '0').split(' ')[0]) || 0,
    diskTotalKb: Number(disk[1]) || 0,
    diskUsedKb: Number(disk[2]) || 0,
    netRxBytes: rx,
    netTxBytes: tx,
    ips: (s.ip?.[0] ?? '').split(/\s+/).filter(Boolean),
    processes: Number(s.procs?.[0]) || 0,
  };
}

export async function getMetrics(conn: Connection): Promise<Metrics> {
  return parseMetrics(await conn.text(METRICS_SCRIPT, { tag: 'system.metrics', timeoutMs: 15000 }));
}

export function cpuPercent(prev: CpuSample | undefined, cur: CpuSample): number {
  if (!prev) return 0;
  const dt = cur.total - prev.total;
  const di = cur.idle - prev.idle;
  if (dt <= 0) return 0;
  return Math.max(0, Math.min(100, (1 - di / dt) * 100));
}

/** Decode `vcgencmd get_throttled` bit flags into human readable warnings. */
export function decodeThrottled(value: number | null): { now: string[]; past: string[] } {
  if (value === null) return { now: [], past: [] };
  const flags: [number, string][] = [
    [0, 'Under-voltage'],
    [1, 'ARM frequency capped'],
    [2, 'Throttled'],
    [3, 'Soft temperature limit'],
  ];
  return {
    now: flags.filter(([b]) => value & (1 << b)).map(([, n]) => n),
    past: flags.filter(([b]) => value & (1 << (b + 16))).map(([, n]) => n),
  };
}

export async function reboot(conn: Connection) {
  // Detach so the SSH command returns before the network goes down.
  await conn.run('nohup sh -c "sleep 1; systemctl reboot" >/dev/null 2>&1 &', { sudo: true, tag: 'power.reboot' });
}

export async function shutdown(conn: Connection) {
  await conn.run('nohup sh -c "sleep 1; systemctl poweroff" >/dev/null 2>&1 &', { sudo: true, tag: 'power.shutdown' });
}
