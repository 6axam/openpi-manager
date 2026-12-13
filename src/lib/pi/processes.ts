import type { Connection } from '../ssh/connection';

export interface Proc {
  pid: number;
  user: string;
  cpu: number;
  mem: number;
  rssKb: number;
  elapsed: string;
  command: string;
  args: string;
}

export type ProcSort = 'cpu' | 'mem';

export function parseProcesses(out: string): Proc[] {
  return out
    .split('\n')
    .slice(1)
    .map((line) => {
      const m = line.trim().match(/^(\d+)\s+(\S+)\s+([\d.]+)\s+([\d.]+)\s+(\d+)\s+(\S+)\s+(\S+)\s*(.*)$/);
      if (!m) return null;
      return {
        pid: Number(m[1]),
        user: m[2],
        cpu: Number(m[3]),
        mem: Number(m[4]),
        rssKb: Number(m[5]),
        elapsed: m[6],
        command: m[7],
        args: m[8],
      };
    })
    .filter((p): p is Proc => p !== null);
}

export async function listProcesses(conn: Connection, sort: ProcSort = 'cpu', limit = 80): Promise<Proc[]> {
  const out = await conn.text(
    `ps -eo pid,user,pcpu,pmem,rss,etime,comm,args --sort=-${sort === 'cpu' ? 'pcpu' : 'rss'} | head -n ${limit + 1}`,
    { tag: 'proc.list' }
  );
  return parseProcesses(out);
}

export async function killProcess(conn: Connection, pid: number, signal: 'TERM' | 'KILL' = 'TERM', sudo = false) {
  await conn.run(`kill -${signal} ${pid}`, { sudo, tag: 'proc.kill' });
}
