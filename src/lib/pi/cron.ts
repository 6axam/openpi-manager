import { q, toBase64 } from '../shell';
import type { Connection } from '../ssh/connection';

/**
 * Crontab management. We parse the crontab into lines, edit jobs and write
 * everything back — unknown lines and comments are preserved verbatim.
 *
 * Conventions used by OpenPi Manager (still valid crontab syntax):
 *   "# pim: <label>"        on the line above a job = its display name
 *   "#pim-off# <job line>"  = a disabled job
 */

export type CronScope = 'user' | 'root';

export interface CronJob {
  kind: 'job';
  schedule: string;
  command: string;
  enabled: boolean;
  label?: string;
}

export type CronLine = CronJob | { kind: 'env'; raw: string; name: string; value: string } | { kind: 'raw'; raw: string };

const LABEL_PREFIX = '# pim: ';
const OFF_PREFIX = '#pim-off# ';
const SPECIALS = ['@reboot', '@yearly', '@annually', '@monthly', '@weekly', '@daily', '@midnight', '@hourly'];

/** Split a job line into schedule + command. Returns null if not a job. */
export function splitJob(line: string): { schedule: string; command: string } | null {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#')) return null;
  const first = trimmed.split(/\s+/)[0];
  if (SPECIALS.includes(first)) {
    const command = trimmed.slice(first.length).trim();
    return command ? { schedule: first, command } : null;
  }
  const m = trimmed.match(/^(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(.+)$/);
  if (!m) return null;
  const fields = m.slice(1, 6);
  if (!fields.every((f) => /^[\d*,/\-a-zA-Z]+$/.test(f))) return null;
  return { schedule: fields.join(' '), command: m[6] };
}

export function parseCrontab(text: string): CronLine[] {
  const out: CronLine[] = [];
  let pendingLabel: string | undefined;
  for (const raw of text.replace(/\r\n/g, '\n').split('\n')) {
    if (raw.startsWith(LABEL_PREFIX)) {
      if (pendingLabel !== undefined) out.push({ kind: 'raw', raw: LABEL_PREFIX + pendingLabel });
      pendingLabel = raw.slice(LABEL_PREFIX.length).trim();
      continue;
    }
    const disabled = raw.startsWith(OFF_PREFIX);
    const job = splitJob(disabled ? raw.slice(OFF_PREFIX.length) : raw);
    if (job) {
      out.push({ kind: 'job', ...job, enabled: !disabled, label: pendingLabel });
      pendingLabel = undefined;
      continue;
    }
    if (pendingLabel !== undefined) {
      out.push({ kind: 'raw', raw: LABEL_PREFIX + pendingLabel });
      pendingLabel = undefined;
    }
    const env = raw.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (env) out.push({ kind: 'env', raw, name: env[1], value: env[2] });
    else out.push({ kind: 'raw', raw });
  }
  if (pendingLabel !== undefined) out.push({ kind: 'raw', raw: LABEL_PREFIX + pendingLabel });
  // Drop the trailing empty line produced by the final newline.
  while (out.length && out[out.length - 1].kind === 'raw' && (out[out.length - 1] as { raw: string }).raw === '') out.pop();
  return out;
}

export function serializeCrontab(lines: CronLine[]): string {
  const out: string[] = [];
  for (const l of lines) {
    if (l.kind !== 'job') {
      out.push(l.raw);
      continue;
    }
    if (l.label) out.push(LABEL_PREFIX + l.label.replace(/\n/g, ' '));
    out.push(`${l.enabled ? '' : OFF_PREFIX}${l.schedule} ${l.command.replace(/\n/g, ' ')}`);
  }
  return out.join('\n') + '\n';
}

// ------------------------------------------------------------ schedules

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const EXPAND: Record<string, string> = {
  '@yearly': '0 0 1 1 *',
  '@annually': '0 0 1 1 *',
  '@monthly': '0 0 1 * *',
  '@weekly': '0 0 * * 0',
  '@daily': '0 0 * * *',
  '@midnight': '0 0 * * *',
  '@hourly': '0 * * * *',
};

interface FieldSpec {
  min: number;
  max: number;
  names?: string[];
  nameOffset?: number;
}

const SPECS: FieldSpec[] = [
  { min: 0, max: 59 },
  { min: 0, max: 23 },
  { min: 1, max: 31 },
  { min: 1, max: 12, names: MONTHS, nameOffset: 1 },
  { min: 0, max: 7, names: DAYS, nameOffset: 0 },
];

function parseValue(v: string, spec: FieldSpec): number {
  const idx = spec.names?.indexOf(v.toLowerCase().slice(0, 3)) ?? -1;
  const n = idx >= 0 ? idx + (spec.nameOffset ?? 0) : Number(v);
  if (!Number.isInteger(n) || n < spec.min || n > spec.max) throw new Error(`"${v}" is out of range ${spec.min}-${spec.max}`);
  return n;
}

/** Expand one cron field into the set of matching values. */
export function parseField(field: string, spec: FieldSpec): Set<number> {
  const out = new Set<number>();
  for (const part of field.split(',')) {
    const [rangePart, stepPart] = part.split('/');
    const step = stepPart === undefined ? 1 : Number(stepPart);
    if (!Number.isInteger(step) || step < 1) throw new Error(`Bad step "${stepPart}"`);
    let lo: number;
    let hi: number;
    if (rangePart === '*') {
      lo = spec.min;
      hi = spec.max;
    } else if (rangePart.includes('-')) {
      const [a, b] = rangePart.split('-');
      lo = parseValue(a, spec);
      hi = parseValue(b, spec);
      if (hi < lo) throw new Error(`Bad range "${rangePart}"`);
    } else {
      lo = parseValue(rangePart, spec);
      hi = stepPart === undefined ? lo : spec.max;
    }
    for (let v = lo; v <= hi; v += step) out.add(v);
  }
  if (spec.max === 7 && out.has(7)) out.add(0); // Sunday is 0 or 7
  return out;
}

export interface ParsedSchedule {
  minutes: Set<number>;
  hours: Set<number>;
  dom: Set<number>;
  months: Set<number>;
  dow: Set<number>;
  domRestricted: boolean;
  dowRestricted: boolean;
}

export function parseSchedule(schedule: string): ParsedSchedule | null {
  const s = EXPAND[schedule.trim()] ?? schedule.trim();
  if (s === '@reboot') return null;
  const f = s.split(/\s+/);
  if (f.length !== 5) throw new Error('A schedule needs 5 fields: minute hour day month weekday');
  const sets = f.map((x, i) => parseField(x, SPECS[i]));
  return {
    minutes: sets[0],
    hours: sets[1],
    dom: sets[2],
    months: sets[3],
    dow: sets[4],
    domRestricted: f[2] !== '*',
    dowRestricted: f[4] !== '*',
  };
}

export function validateSchedule(schedule: string): string | null {
  try {
    parseSchedule(schedule);
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

function matchesDay(p: ParsedSchedule, d: Date): boolean {
  const domOk = p.dom.has(d.getDate());
  const dowOk = p.dow.has(d.getDay());
  // Vixie cron: if both day fields are restricted, either may match.
  if (p.domRestricted && p.dowRestricted) return domOk || dowOk;
  if (p.domRestricted) return domOk;
  if (p.dowRestricted) return dowOk;
  return true;
}

/** Next run times in local time of the given clock (the Pi's timezone may differ). */
export function nextRuns(schedule: string, count = 3, from = new Date()): Date[] {
  const p = parseSchedule(schedule);
  if (!p) return [];
  const out: Date[] = [];
  const d = new Date(from.getTime());
  d.setSeconds(0, 0);
  d.setMinutes(d.getMinutes() + 1);
  const limit = from.getTime() + 366 * 24 * 3600 * 1000 * 5;
  while (out.length < count && d.getTime() < limit) {
    if (!p.months.has(d.getMonth() + 1) || !matchesDay(p, d)) {
      d.setDate(d.getDate() + 1);
      d.setHours(0, 0, 0, 0);
      continue;
    }
    if (!p.hours.has(d.getHours())) {
      d.setHours(d.getHours() + 1, 0, 0, 0);
      continue;
    }
    if (p.minutes.has(d.getMinutes())) out.push(new Date(d.getTime()));
    d.setMinutes(d.getMinutes() + 1);
  }
  return out;
}

const pad = (n: number) => String(n).padStart(2, '0');

function list(values: number[], names?: string[]): string {
  const labels = values.map((v) => (names ? names[v] : String(v)));
  return labels.length <= 2 ? labels.join(' and ') : `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;
}

/** Human readable description, e.g. "Every 5 minutes", "At 03:30 on Monday". */
export function describeSchedule(schedule: string): string {
  const s = schedule.trim();
  if (s === '@reboot') return 'At every boot';
  let f: string[];
  try {
    parseSchedule(s);
    f = (EXPAND[s] ?? s).split(/\s+/);
  } catch (e) {
    return e instanceof Error ? `Invalid: ${e.message}` : 'Invalid schedule';
  }
  const [mi, ho, dom, mon, dow] = f;
  const p = parseSchedule(s)!;
  let time: string;
  const stepMin = mi.match(/^\*\/(\d+)$/);
  const stepHour = ho.match(/^\*\/(\d+)$/);
  if (mi === '*' && ho === '*') time = 'Every minute';
  else if (stepMin && ho === '*') time = `Every ${stepMin[1]} minutes`;
  else if (/^\d+$/.test(mi) && ho === '*') time = Number(mi) === 0 ? 'Every hour' : `Every hour at minute ${mi}`;
  else if (/^\d+$/.test(mi) && stepHour) time = `Every ${stepHour[1]} hours at minute ${mi}`;
  else if (/^\d+$/.test(mi) && /^[\d,]+$/.test(ho)) time = `At ${[...p.hours].sort((a, b) => a - b).map((h) => `${pad(h)}:${pad(Number(mi))}`).join(', ')}`;
  else if (mi === '*') time = `Every minute during hour ${list([...p.hours].sort((a, b) => a - b))}`;
  else time = `At minute ${mi} past hour ${ho}`;

  const parts = [time];
  if (dom !== '*') parts.push(`on day ${list([...p.dom].sort((a, b) => a - b))} of the month`);
  if (dow !== '*') {
    const days = [...p.dow].filter((d) => d !== 7).sort((a, b) => a - b);
    const weekdays = days.length === 5 && [1, 2, 3, 4, 5].every((d) => days.includes(d));
    parts.push(dom !== '*' ? `or on ${list(days, DAY_NAMES)}` : weekdays ? 'on weekdays' : `on ${list(days, DAY_NAMES)}`);
  }
  if (mon !== '*') parts.push(`in ${list([...p.months].sort((a, b) => a - b).map((m) => m - 1), MONTH_NAMES)}`);
  if (parts.length === 1 && /^At /.test(time)) parts.push('every day');
  return parts.join(' ');
}

export const SCHEDULE_PRESETS: { label: string; schedule: string }[] = [
  { label: 'Every minute', schedule: '* * * * *' },
  { label: 'Every 5 min', schedule: '*/5 * * * *' },
  { label: 'Every 15 min', schedule: '*/15 * * * *' },
  { label: 'Hourly', schedule: '0 * * * *' },
  { label: 'Daily 03:00', schedule: '0 3 * * *' },
  { label: 'Weekdays 08:00', schedule: '0 8 * * 1-5' },
  { label: 'Sundays 04:00', schedule: '0 4 * * 0' },
  { label: 'Monthly', schedule: '0 0 1 * *' },
  { label: 'At boot', schedule: '@reboot' },
];

// ------------------------------------------------------------ remote I/O

export async function readCrontab(conn: Connection, scope: CronScope): Promise<string> {
  const r = await conn.run('crontab -l', { sudo: scope === 'root', check: false, tag: `cron.read.${scope}` });
  if (r.code === 0) return r.output;
  if (/no crontab for/i.test(r.output)) return '';
  if (/not found/i.test(r.output)) throw new Error('cron is not installed. Install it with: sudo apt install cron');
  throw new Error(r.output.trim() || 'Could not read crontab');
}

/**
 * Write a crontab. If `expected` is given and the remote crontab changed
 * since it was read, the write is refused instead of clobbering it.
 */
export async function writeCrontab(conn: Connection, scope: CronScope, text: string, expected?: string) {
  if (expected !== undefined) {
    const current = await readCrontab(conn, scope);
    if (current.trim() !== expected.trim()) throw new Error('The crontab was changed on the Pi since it was loaded. Pull to refresh and try again.');
  }
  // Keep only the path safe, the body travels base64-encoded.
  await conn.run(`printf %s ${q(toBase64(text))} | base64 -d | crontab -`, { sudo: scope === 'root', tag: `cron.write.${scope}` });
}

export async function cronServiceActive(conn: Connection): Promise<boolean> {
  const out = await conn.text('systemctl is-active cron 2>/dev/null || systemctl is-active crond 2>/dev/null || true', { tag: 'cron.service' });
  return /^active/m.test(out);
}

export interface SystemCronEntry {
  source: string;
  schedule: string;
  user: string;
  command: string;
}

/** /etc/crontab and /etc/cron.d/* (these have a user column). */
export function parseSystemCron(out: string): SystemCronEntry[] {
  const entries: SystemCronEntry[] = [];
  let source = '';
  for (const line of out.split('\n')) {
    if (line.startsWith('@@')) {
      source = line.slice(2).trim();
      continue;
    }
    const job = splitJob(line);
    if (!job) continue;
    const m = job.command.match(/^(\S+)\s+(.*)$/);
    if (m) entries.push({ source, schedule: job.schedule, user: m[1], command: m[2] });
  }
  return entries;
}

export async function listSystemCron(conn: Connection): Promise<SystemCronEntry[]> {
  const out = await conn.text('for f in /etc/crontab /etc/cron.d/*; do [ -f "$f" ] && { echo "@@$f"; cat "$f"; }; done', { tag: 'cron.system', check: false });
  return parseSystemCron(out);
}

export interface SystemdTimer {
  id: string;
  unit: string;
  description: string;
  next: string;
  last: string;
  active: string;
}

export function parseTimers(out: string): SystemdTimer[] {
  const timers: SystemdTimer[] = [];
  for (const block of out.split(/\n\s*\n/)) {
    const kv: Record<string, string> = {};
    for (const line of block.split('\n')) {
      const i = line.indexOf('=');
      if (i > 0) kv[line.slice(0, i)] = line.slice(i + 1);
    }
    if (!kv.Id) continue;
    timers.push({
      id: kv.Id,
      unit: kv.Unit ?? '',
      description: kv.Description ?? '',
      next: kv.NextElapseUSecRealtime ?? '',
      last: kv.LastTriggerUSec ?? '',
      active: kv.ActiveState ?? '',
    });
  }
  return timers.sort((a, b) => a.id.localeCompare(b.id));
}

export async function listTimers(conn: Connection): Promise<SystemdTimer[]> {
  const out = await conn.text("systemctl show '*.timer' --all -p Id,Unit,Description,NextElapseUSecRealtime,LastTriggerUSec,ActiveState --no-pager", {
    tag: 'cron.timers',
    check: false,
  });
  return parseTimers(out);
}

/** Suggested log redirect appended to a job's command. */
export function withLog(command: string, label: string): string {
  const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'job';
  return `${command} >> $HOME/cron-${slug}.log 2>&1`;
}
