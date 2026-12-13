import type { Connection } from '../ssh/connection';

/**
 * Live process monitoring.
 *
 * `ps %cpu` is the average over a process's whole lifetime, which is useless
 * for "what is busy right now". Like `top`, we sample per-process CPU ticks
 * (/proc/<pid>/stat utime+stime) and total CPU jiffies (/proc/stat) on every
 * poll and compute usage from the deltas between two samples.
 */

export interface Proc {
  pid: number;
  ppid: number;
  user: string;
  /** Current CPU usage, top-style: 100 = one full core. */
  cpu: number;
  /** Percentage of total RAM. */
  mem: number;
  rssKb: number;
  elapsed: string;
  state: string;
  threads: number;
  nice: number;
  command: string;
  args: string;
}

export interface ProcSample {
  timestamp: number;
  totalJiffies: number;
  ncpu: number;
  memTotalKb: number;
  /** pid -> utime+stime ticks */
  ticks: Map<number, number>;
  rows: Omit<Proc, 'cpu' | 'mem'>[];
  /** Lifetime-average CPU from ps, used until a second sample exists. */
  psCpu: Map<number, number>;
}

export interface ProcSummary {
  total: number;
  running: number;
  sleeping: number;
  zombie: number;
  threads: number;
}

const SAMPLE_SCRIPT = `
echo @@stat; head -1 /proc/stat
echo @@ncpu; nproc 2>/dev/null || grep -c ^processor /proc/cpuinfo
echo @@mem; awk '/^MemTotal:/{print $2}' /proc/meminfo
echo @@ps; ps -eo pid=,ppid=,user:20=,rss=,etime=,pcpu=,args=
echo @@pstat; cat /proc/[0-9]*/stat 2>/dev/null
`;

function sections(out: string): Record<string, string[]> {
  const res: Record<string, string[]> = {};
  let cur = '';
  for (const line of out.split('\n')) {
    if (line.startsWith('@@')) {
      cur = line.slice(2).trim();
      res[cur] = [];
    } else if (cur && line.trim()) res[cur].push(line);
  }
  return res;
}

export function totalJiffies(statLine: string): number {
  return statLine
    .trim()
    .split(/\s+/)
    .slice(1, 9)
    .reduce((a, b) => a + (Number(b) || 0), 0);
}

export interface PidStat {
  pid: number;
  comm: string;
  state: string;
  ppid: number;
  ticks: number;
  nice: number;
  threads: number;
  startTicks: number;
}

/** Parse one /proc/<pid>/stat line. comm may contain spaces and parentheses. */
export function parsePidStat(line: string): PidStat | null {
  const open = line.indexOf('(');
  const close = line.lastIndexOf(')');
  if (open < 0 || close < open) return null;
  const pid = Number(line.slice(0, open).trim());
  const f = line.slice(close + 2).trim().split(/\s+/); // f[0] = field 3 (state)
  if (!Number.isFinite(pid) || f.length < 20) return null;
  return {
    pid,
    comm: line.slice(open + 1, close),
    state: f[0],
    ppid: Number(f[1]),
    ticks: Number(f[11]) + Number(f[12]),
    nice: Number(f[16]),
    threads: Number(f[17]),
    startTicks: Number(f[19]),
  };
}

export function parseProcSample(out: string, timestamp = Date.now()): ProcSample {
  const s = sections(out);
  const stats = new Map<number, PidStat>();
  for (const l of s.pstat ?? []) {
    const p = parsePidStat(l);
    if (p) stats.set(p.pid, p);
  }
  const rows: ProcSample['rows'] = [];
  const psCpu = new Map<number, number>();
  for (const l of s.ps ?? []) {
    const m = l.trim().match(/^(\d+)\s+(\d+)\s+(\S+)\s+(\d+)\s+(\S+)\s+([\d.]+)\s*(.*)$/);
    if (!m) continue;
    const pid = Number(m[1]);
    const st = stats.get(pid);
    psCpu.set(pid, Number(m[6]));
    rows.push({
      pid,
      ppid: Number(m[2]),
      user: m[3],
      rssKb: Number(m[4]),
      elapsed: m[5],
      args: m[7],
      command: st?.comm ?? (m[7].split(/\s+/)[0] ?? '').split('/').pop() ?? '',
      state: st?.state ?? '?',
      threads: st?.threads ?? 1,
      nice: st?.nice ?? 0,
    });
  }
  const ticks = new Map<number, number>();
  for (const [pid, st] of stats) ticks.set(pid, st.ticks);
  return {
    timestamp,
    totalJiffies: totalJiffies(s.stat?.[0] ?? ''),
    ncpu: Number(s.ncpu?.[0]) || 1,
    memTotalKb: Number(s.mem?.[0]) || 0,
    ticks,
    rows,
    psCpu,
  };
}

/** Combine the previous and current sample into live per-process usage. */
export function computeProcs(prev: ProcSample | undefined, cur: ProcSample): Proc[] {
  const dTotal = prev ? cur.totalJiffies - prev.totalJiffies : 0;
  return cur.rows.map((r) => {
    let cpu: number;
    if (prev && dTotal > 0) {
      const before = prev.ticks.get(r.pid);
      const now = cur.ticks.get(r.pid);
      // A brand-new process: count all its ticks as within this interval.
      const d = now === undefined ? 0 : now - (before ?? 0);
      cpu = Math.max(0, (d / dTotal) * cur.ncpu * 100);
    } else {
      cpu = cur.psCpu.get(r.pid) ?? 0;
    }
    return { ...r, cpu, mem: cur.memTotalKb ? (r.rssKb / cur.memTotalKb) * 100 : 0 };
  });
}

export function summarize(procs: Proc[]): ProcSummary {
  return {
    total: procs.length,
    running: procs.filter((p) => p.state === 'R').length,
    sleeping: procs.filter((p) => p.state === 'S' || p.state === 'I' || p.state === 'D').length,
    zombie: procs.filter((p) => p.state === 'Z').length,
    threads: procs.reduce((a, p) => a + p.threads, 0),
  };
}

export async function sampleProcesses(conn: Connection): Promise<ProcSample> {
  return parseProcSample(await conn.text(SAMPLE_SCRIPT, { tag: 'proc.sample', timeoutMs: 20000 }));
}

export type ProcSort = 'cpu' | 'mem' | 'pid' | 'name';

export function sortProcs(procs: Proc[], sort: ProcSort): Proc[] {
  const list = [...procs];
  switch (sort) {
    case 'cpu':
      return list.sort((a, b) => b.cpu - a.cpu || b.rssKb - a.rssKb);
    case 'mem':
      return list.sort((a, b) => b.rssKb - a.rssKb);
    case 'pid':
      return list.sort((a, b) => a.pid - b.pid);
    case 'name':
      return list.sort((a, b) => a.command.localeCompare(b.command));
  }
}

export type ProcTreeRow = Proc & { depth: number };

export const isKernelThread = (p: Pick<Proc, 'pid' | 'ppid'>) => p.pid === 2 || p.ppid === 2;

/** Flatten processes into a parent → children tree, siblings sorted. */
export function buildTree(procs: Proc[], sort: ProcSort): ProcTreeRow[] {
  const pids = new Set(procs.map((p) => p.pid));
  const byParent = new Map<number, Proc[]>();
  for (const p of procs) {
    const parent = pids.has(p.ppid) && p.ppid !== p.pid ? p.ppid : 0;
    if (!byParent.has(parent)) byParent.set(parent, []);
    byParent.get(parent)!.push(p);
  }
  const out: ProcTreeRow[] = [];
  const seen = new Set<number>();
  const walk = (ppid: number, depth: number) => {
    for (const p of sortProcs(byParent.get(ppid) ?? [], sort)) {
      if (seen.has(p.pid)) continue;
      seen.add(p.pid);
      out.push({ ...p, depth });
      walk(p.pid, depth + 1);
    }
  };
  walk(0, 0);
  return out;
}

export const STATE_LABELS: Record<string, string> = {
  R: 'running',
  S: 'sleeping',
  D: 'disk wait',
  I: 'idle',
  Z: 'zombie',
  T: 'stopped',
  t: 'traced',
  X: 'dead',
};

// ---------------------------------------------------------------- detail

/** What a process belongs to, derived from its cgroup. */
export type ProcOwner =
  | { kind: 'service'; unit: string }
  | { kind: 'container'; id: string }
  | { kind: 'session'; name: string }
  | { kind: 'other'; path: string };

export function ownerFromCgroup(cgroup: string): ProcOwner | null {
  // cgroup v2: "0::/system.slice/docker-<id>.scope"; v1 has several lines.
  const lines = cgroup.split('\n').map((l) => l.split(':').slice(2).join(':')).filter(Boolean);
  const path = lines.find((p) => p.includes('docker') || p.includes('.service')) ?? lines[0];
  if (!path) return null;
  const docker = path.match(/docker[-/]([0-9a-f]{12,64})/);
  if (docker) return { kind: 'container', id: docker[1] };
  const unit = path.match(/([^/]+\.service)(?:\/|$)/);
  if (unit && !/^user@\d+\.service$/.test(unit[1])) return { kind: 'service', unit: unit[1] };
  const session = path.match(/(session-[^/]+\.scope)/);
  if (session) return { kind: 'session', name: session[1] };
  return { kind: 'other', path };
}

export interface ProcDetail {
  pid: number;
  comm: string;
  state: string;
  ppid: number;
  user: string;
  nice: number;
  threads: number;
  cmdline: string;
  exe: string;
  cwd: string;
  openFiles: number | null;
  rssKb: number;
  vmKb: number;
  swapKb: number;
  ctxVoluntary: number;
  ctxInvoluntary: number;
  startedAt: string;
  owner: ProcOwner | null;
  children: { pid: number; comm: string }[];
  ports: string[];
  /** For live CPU computation. */
  ticks: number;
  totalJiffies: number;
  ncpu: number;
  memTotalKb: number;
  timestamp: number;
}

const detailScript = (pid: number) => `
p=${pid}
[ -r /proc/$p/stat ] || { echo "Process $p no longer exists"; exit 3; }
echo @@stat; cat /proc/$p/stat
echo @@cmd; tr '\\0' ' ' < /proc/$p/cmdline; echo
echo @@status; grep -E '^(VmRSS|VmSize|VmSwap|voluntary_ctxt_switches|nonvoluntary_ctxt_switches):' /proc/$p/status
echo @@cgroup; cat /proc/$p/cgroup 2>/dev/null
echo @@exe; readlink /proc/$p/exe 2>/dev/null
echo @@cwd; readlink /proc/$p/cwd 2>/dev/null
echo @@fds; ls /proc/$p/fd 2>/dev/null | wc -l; ls -d /proc/$p/fd/0 >/dev/null 2>&1 && echo ok
echo @@user; ps -o user:32= -p $p
echo @@start; ps -o lstart= -p $p
echo @@children; ps -o pid=,comm= --ppid $p
echo @@ports; ss -tulpnH 2>/dev/null | grep "pid=$p," | awk '{print $1" "$5}'
echo @@sys; head -1 /proc/stat; nproc; awk '/^MemTotal:/{print $2}' /proc/meminfo
`;

export function parseProcDetail(pid: number, out: string, timestamp = Date.now()): ProcDetail {
  const s = sections(out);
  const st = parsePidStat(s.stat?.[0] ?? '');
  const status: Record<string, number> = {};
  for (const l of s.status ?? []) {
    const [k, v] = l.split(':');
    status[k.trim()] = parseInt(v, 10) || 0;
  }
  const fds = s.fds ?? [];
  const sys = s.sys ?? [];
  return {
    pid,
    comm: st?.comm ?? '',
    state: st?.state ?? '?',
    ppid: st?.ppid ?? 0,
    nice: st?.nice ?? 0,
    threads: st?.threads ?? 0,
    user: s.user?.[0]?.trim() ?? '',
    cmdline: (s.cmd?.[0] ?? '').trim(),
    exe: s.exe?.[0]?.trim() ?? '',
    cwd: s.cwd?.[0]?.trim() ?? '',
    // When /proc/<pid>/fd isn't readable, `ls | wc -l` prints 0 — don't report that as 0 files.
    openFiles: fds[1] === 'ok' ? Number(fds[0]) || 0 : null,
    rssKb: status.VmRSS ?? 0,
    vmKb: status.VmSize ?? 0,
    swapKb: status.VmSwap ?? 0,
    ctxVoluntary: status.voluntary_ctxt_switches ?? 0,
    ctxInvoluntary: status.nonvoluntary_ctxt_switches ?? 0,
    startedAt: s.start?.[0]?.trim() ?? '',
    owner: ownerFromCgroup((s.cgroup ?? []).join('\n')),
    children: (s.children ?? [])
      .map((l) => l.trim().match(/^(\d+)\s+(.*)$/))
      .filter((m): m is RegExpMatchArray => !!m)
      .map((m) => ({ pid: Number(m[1]), comm: m[2] })),
    ports: (s.ports ?? []).map((l) => l.trim()).filter(Boolean),
    ticks: st?.ticks ?? 0,
    totalJiffies: totalJiffies(sys[0] ?? ''),
    ncpu: Number(sys[1]) || 1,
    memTotalKb: Number(sys[2]) || 0,
    timestamp,
  };
}

export async function getProcDetail(conn: Connection, pid: number, sudo = false): Promise<ProcDetail> {
  return parseProcDetail(pid, await conn.text(detailScript(pid), { tag: 'proc.detail', sudo, timeoutMs: 15000 }));
}

export function detailCpu(prev: ProcDetail | undefined, cur: ProcDetail): number | null {
  if (!prev) return null;
  const dTotal = cur.totalJiffies - prev.totalJiffies;
  if (dTotal <= 0) return null;
  return Math.max(0, ((cur.ticks - prev.ticks) / dTotal) * cur.ncpu * 100);
}

export async function killProcess(conn: Connection, pid: number, signal: 'TERM' | 'KILL' | 'HUP' | 'STOP' | 'CONT' = 'TERM', sudo = false) {
  await conn.run(`kill -${signal} ${pid}`, { sudo, tag: 'proc.kill' });
}

export async function reniceProcess(conn: Connection, pid: number, nice: number, sudo = false) {
  if (!Number.isInteger(nice) || nice < -20 || nice > 19) throw new Error('Nice must be between -20 and 19');
  await conn.run(`renice -n ${nice} -p ${pid}`, { sudo, tag: 'proc.renice' });
}
