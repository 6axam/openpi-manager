import { q } from '../shell';
import type { Connection } from '../ssh/connection';

export interface Service {
  unit: string;
  name: string;
  load: string;
  active: string;
  sub: string;
  description: string;
  enabled: string;
}

export function parseServices(units: string, files: string): Service[] {
  const enabled: Record<string, string> = {};
  for (const line of files.split('\n')) {
    const [unit, state] = line.trim().split(/\s+/);
    if (unit) enabled[unit] = state ?? '';
  }
  const out: Service[] = [];
  const seen = new Set<string>();
  for (const line of units.split('\n')) {
    const m = line.trim().replace(/^●\s*/, '').match(/^(\S+\.service)\s+(\S+)\s+(\S+)\s+(\S+)\s*(.*)$/);
    if (!m) continue;
    seen.add(m[1]);
    out.push({
      unit: m[1],
      name: m[1].replace(/\.service$/, ''),
      load: m[2],
      active: m[3],
      sub: m[4],
      description: m[5],
      enabled: enabled[m[1]] ?? '',
    });
  }
  // Installed but never loaded (disabled) services don't show in list-units.
  for (const [unit, state] of Object.entries(enabled)) {
    if (seen.has(unit) || unit.includes('@') || !unit.endsWith('.service')) continue;
    out.push({
      unit,
      name: unit.replace(/\.service$/, ''),
      load: 'loaded',
      active: 'inactive',
      sub: 'dead',
      description: '',
      enabled: state,
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export async function listServices(conn: Connection): Promise<Service[]> {
  const out = await conn.text(
    'systemctl list-units --type=service --all --no-pager --no-legend --plain; echo @@FILES; systemctl list-unit-files --type=service --no-pager --no-legend',
    { tag: 'services.list' }
  );
  const [units, files = ''] = out.split('@@FILES');
  return parseServices(units, files);
}

export type ServiceAction = 'start' | 'stop' | 'restart' | 'reload' | 'enable' | 'disable';

export async function serviceAction(conn: Connection, unit: string, action: ServiceAction) {
  const cmd = action === 'enable' || action === 'disable' ? `systemctl ${action} --now ${q(unit)}` : `systemctl ${action} ${q(unit)}`;
  await conn.run(cmd, { sudo: true, tag: `services.${action}`, timeoutMs: 60000 });
}

export async function serviceStatus(conn: Connection, unit: string): Promise<string> {
  const r = await conn.run(`systemctl status --no-pager --lines=0 ${q(unit)}`, { check: false, tag: 'services.status' });
  return r.output;
}

export async function journal(
  conn: Connection,
  opts: { unit?: string; lines?: number; priority?: string; boot?: boolean; grep?: string } = {}
): Promise<string> {
  const parts = ['journalctl', '--no-pager', '-o', 'short-iso', '-n', String(opts.lines ?? 200)];
  if (opts.unit) parts.push('-u', q(opts.unit));
  if (opts.priority) parts.push('-p', q(opts.priority));
  if (opts.boot) parts.push('-b');
  if (opts.grep) parts.push('-g', q(opts.grep));
  // Reading the full journal usually needs root (or the adm group); try plain first.
  const cmd = parts.join(' ');
  const r = await conn.run(cmd, { check: false, tag: 'logs.journal', timeoutMs: 30000 });
  if (r.code === 0 && !/no journal files were found|not seeing messages/i.test(r.output)) return r.output;
  const s = await conn.run(cmd, { sudo: true, check: false, tag: 'logs.journal', timeoutMs: 30000 });
  return s.output || r.output;
}
