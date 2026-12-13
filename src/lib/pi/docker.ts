import { q } from '../shell';
import type { Connection } from '../ssh/connection';

export interface Container {
  id: string;
  name: string;
  image: string;
  state: string;
  status: string;
  ports: string;
  createdAt: string;
  composeProject?: string;
  composeService?: string;
  composeDir?: string;
  health?: 'healthy' | 'unhealthy' | 'starting';
}

export interface DockerImage {
  id: string;
  repository: string;
  tag: string;
  size: string;
  createdSince: string;
}

export interface ContainerStats {
  id: string;
  name: string;
  cpu: string;
  mem: string;
  memPerc: string;
  net: string;
  /** Parsed values for charts. */
  cpuPct: number;
  memPct: number;
  memBytes: number;
  memLimitBytes: number;
  netRx: number;
  netTx: number;
  blockRead: number;
  blockWrite: number;
  pids: number;
}

interface RawStats {
  ID?: string;
  Container?: string;
  Name: string;
  CPUPerc: string;
  MemUsage: string;
  MemPerc: string;
  NetIO: string;
  BlockIO?: string;
  PIDs?: string;
}

export function parseStats(s: RawStats): ContainerStats {
  const [memBytes, memLimitBytes] = parsePair(s.MemUsage);
  const [netRx, netTx] = parsePair(s.NetIO);
  const [blockRead, blockWrite] = parsePair(s.BlockIO ?? '0B / 0B');
  return {
    id: s.ID ?? s.Container ?? '',
    name: s.Name,
    cpu: s.CPUPerc,
    mem: s.MemUsage,
    memPerc: s.MemPerc,
    net: s.NetIO,
    cpuPct: parseFloat(s.CPUPerc) || 0,
    memPct: parseFloat(s.MemPerc) || 0,
    memBytes,
    memLimitBytes,
    netRx,
    netTx,
    blockRead,
    blockWrite,
    pids: Number(s.PIDs) || 0,
  };
}

/**
 * Users not in the `docker` group need sudo. Remember which one works per connection.
 */
const sudoNeeded = new WeakMap<Connection, boolean>();

async function docker(conn: Connection, args: string, tag: string, timeoutMs = 30000) {
  const known = sudoNeeded.get(conn);
  if (known !== true) {
    const r = await conn.run(`docker ${args}`, { check: false, tag, timeoutMs });
    if (r.code === 0) {
      sudoNeeded.set(conn, false);
      return r.output;
    }
    if (/not found/.test(r.output) && /docker/.test(r.output) && !/permission/i.test(r.output)) {
      throw new Error('Docker is not installed on this device.');
    }
    if (!/permission denied|docker\.sock/i.test(r.output)) throw new Error(r.output.trim() || 'docker failed');
  }
  const out = (await conn.run(`docker ${args}`, { sudo: true, tag, timeoutMs })).output;
  sudoNeeded.set(conn, true);
  return out;
}

function jsonLines<T>(out: string): T[] {
  return out
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith('{'))
    .map((l) => {
      try {
        return JSON.parse(l) as T;
      } catch {
        return null;
      }
    })
    .filter((x): x is T => x !== null);
}

interface RawContainer {
  ID: string;
  Names: string;
  Image: string;
  State: string;
  Status: string;
  Ports: string;
  CreatedAt: string;
  Labels?: string;
}

export async function listContainers(conn: Connection): Promise<Container[]> {
  const out = await docker(conn, "ps -a --no-trunc --format '{{json .}}'", 'docker.ps');
  return jsonLines<RawContainer>(out).map((c) => ({
    id: c.ID,
    name: c.Names,
    image: c.Image,
    state: c.State,
    status: c.Status,
    ports: c.Ports,
    createdAt: c.CreatedAt,
    composeProject: label(c.Labels, 'com.docker.compose.project'),
    composeService: label(c.Labels, 'com.docker.compose.service'),
    composeDir: label(c.Labels, 'com.docker.compose.project.working_dir'),
    health: parseHealth(c.Status),
  }));
}

function label(labels: string | undefined, key: string): string | undefined {
  if (!labels) return undefined;
  for (const part of labels.split(',')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i) === key) return part.slice(i + 1);
  }
  return undefined;
}

export function parseHealth(status: string): Container['health'] {
  const m = status.match(/\((healthy|unhealthy|health: starting)\)/);
  if (!m) return undefined;
  return m[1] === 'health: starting' ? 'starting' : (m[1] as 'healthy' | 'unhealthy');
}

/** "123.4MiB", "1.2GB", "512kB" → bytes */
export function parseSize(str: string): number {
  const m = str.trim().match(/^([\d.]+)\s*([kKmMgGtT]?)(i?)[bB]?$/);
  if (!m) return 0;
  const base = m[3] ? 1024 : 1000;
  const exp = { '': 0, k: 1, m: 2, g: 3, t: 4 }[m[2].toLowerCase() as '' | 'k' | 'm' | 'g' | 't'] ?? 0;
  return Number(m[1]) * Math.pow(base, exp);
}

/** "1.2MB / 3.4MB" → [bytes, bytes] */
export function parsePair(str: string): [number, number] {
  const [a = '', b = ''] = str.split('/');
  return [parseSize(a), parseSize(b)];
}

export async function listImages(conn: Connection): Promise<DockerImage[]> {
  const out = await docker(conn, "images --format '{{json .}}'", 'docker.images');
  return jsonLines<{ ID: string; Repository: string; Tag: string; Size: string; CreatedSince: string }>(out).map((i) => ({
    id: i.ID,
    repository: i.Repository,
    tag: i.Tag,
    size: i.Size,
    createdSince: i.CreatedSince,
  }));
}

export async function containerStats(conn: Connection): Promise<Record<string, ContainerStats>> {
  const out = await docker(conn, "stats --no-stream --format '{{json .}}'", 'docker.stats', 30000);
  const map: Record<string, ContainerStats> = {};
  for (const s of jsonLines<RawStats>(out)) map[s.Name] = parseStats(s);
  return map;
}

/** Live stats for a single container (docker samples for ~1s). */
export async function containerStatsOne(conn: Connection, id: string): Promise<ContainerStats | null> {
  const out = await docker(conn, `stats --no-stream --format '{{json .}}' ${q(id)}`, 'docker.stats.one', 30000);
  const [s] = jsonLines<RawStats>(out);
  return s ? parseStats(s) : null;
}

export interface ContainerProc {
  pid: number;
  user: string;
  cpu: number;
  rssKb: number;
  elapsed: string;
  args: string;
}

export function parseContainerTop(out: string): ContainerProc[] {
  const lines = out.split('\n').filter((l) => l.trim());
  return lines
    .slice(1)
    .map((l) => {
      const m = l.trim().match(/^(\d+)\s+(\S+)\s+([\d.]+)\s+(\d+)\s+(\S+)\s+(.*)$/);
      return m ? { pid: Number(m[1]), user: m[2], cpu: Number(m[3]), rssKb: Number(m[4]), elapsed: m[5], args: m[6] } : null;
    })
    .filter((p): p is ContainerProc => p !== null);
}

/** Processes running inside a container (host PIDs), via `docker top`. */
export async function containerTop(conn: Connection, id: string): Promise<ContainerProc[]> {
  const out = await docker(conn, `top ${q(id)} -eo pid,user,pcpu,rss,etime,args`, 'docker.top');
  return parseContainerTop(out);
}

export interface DiskUsageRow {
  type: string;
  total: number;
  active: number;
  size: string;
  reclaimable: string;
}

export async function dockerDiskUsage(conn: Connection): Promise<DiskUsageRow[]> {
  const out = await docker(conn, "system df --format '{{json .}}'", 'docker.df', 60000);
  return jsonLines<{ Type: string; TotalCount: string; Active: string; Size: string; Reclaimable: string }>(out).map((r) => ({
    type: r.Type,
    total: Number(r.TotalCount) || 0,
    active: Number(r.Active) || 0,
    size: r.Size,
    reclaimable: r.Reclaimable,
  }));
}

export interface Stack {
  name: string;
  dir?: string;
  containers: Container[];
}

/** Group containers by compose project; standalone containers go last under "". */
export function groupStacks(containers: Container[]): Stack[] {
  const map = new Map<string, Stack>();
  for (const c of containers) {
    const key = c.composeProject ?? '';
    if (!map.has(key)) map.set(key, { name: key, dir: c.composeDir, containers: [] });
    map.get(key)!.containers.push(c);
  }
  return [...map.values()].sort((a, b) => (a.name === '' ? 1 : b.name === '' ? -1 : a.name.localeCompare(b.name)));
}

/** Apply an action to many containers at once (compose files not needed). */
export async function bulkAction(conn: Connection, ids: string[], action: 'start' | 'stop' | 'restart') {
  if (!ids.length) return;
  await docker(conn, `${action} ${ids.map(q).join(' ')}`, `docker.${action}`, 180000);
}

/**
 * Command to update a compose stack (pull new images and recreate). Run it via
 * a streamed task with sudo when dockerNeedsSudo() is true.
 */
export function composeUpdateCommand(dir: string): string {
  return `cd ${q(dir)} && if docker compose version >/dev/null 2>&1; then docker compose pull && docker compose up -d --remove-orphans; else docker-compose pull && docker-compose up -d --remove-orphans; fi`;
}

export type ContainerAction = 'start' | 'stop' | 'restart' | 'pause' | 'unpause' | 'rm';

export async function containerAction(conn: Connection, id: string, action: ContainerAction) {
  const args = action === 'rm' ? `rm -f ${q(id)}` : `${action} ${q(id)}`;
  await docker(conn, args, `docker.${action}`, 90000);
}

export async function containerLogs(conn: Connection, id: string, tail = 300): Promise<string> {
  return docker(conn, `logs --tail ${tail} --timestamps ${q(id)}`, 'docker.logs');
}

export async function inspectContainer(conn: Connection, id: string): Promise<unknown> {
  const out = await docker(conn, `inspect ${q(id)}`, 'docker.inspect');
  try {
    return JSON.parse(out)[0];
  } catch {
    return null;
  }
}

export async function removeImage(conn: Connection, id: string) {
  await docker(conn, `rmi ${q(id)}`, 'docker.rmi', 60000);
}

export async function pruneImages(conn: Connection): Promise<string> {
  return docker(conn, 'image prune -af', 'docker.prune', 180000);
}

/** Command string for streamed operations (pull) — callers pick sudo via needsSudo(). */
export function dockerNeedsSudo(conn: Connection): boolean {
  return sudoNeeded.get(conn) === true;
}
