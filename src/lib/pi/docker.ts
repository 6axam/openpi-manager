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
}

export interface DockerImage {
  id: string;
  repository: string;
  tag: string;
  size: string;
  createdSince: string;
}

export interface ContainerStats {
  name: string;
  cpu: string;
  mem: string;
  memPerc: string;
  net: string;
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
    composeProject: c.Labels?.match(/com\.docker\.compose\.project=([^,]+)/)?.[1],
  }));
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
  for (const s of jsonLines<{ Name: string; CPUPerc: string; MemUsage: string; MemPerc: string; NetIO: string }>(out)) {
    map[s.Name] = { name: s.Name, cpu: s.CPUPerc, mem: s.MemUsage, memPerc: s.MemPerc, net: s.NetIO };
  }
  return map;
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
