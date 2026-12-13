import { fromBase64, q, toBase64 } from '../shell';
import type { Connection } from '../ssh/connection';
import { parseCrontab, readCrontab, serializeCrontab, writeCrontab } from './cron';

/**
 * Metric alerts that keep working while the phone is asleep.
 *
 * The phone can't hold SSH sessions in the background, so the checks run on
 * the Pi: we generate a dependency-free POSIX sh script, run it every minute
 * from the user's crontab, and it pushes notifications itself (ntfy, Telegram
 * or a webhook). Config is also stored on the Pi as JSON so any phone (or a
 * reinstall) sees the same rules.
 */

export type AlertMetric = 'cpu' | 'memory' | 'temperature' | 'disk' | 'swap' | 'load';

export const METRICS: Record<AlertMetric, { label: string; unit: string; defaultThreshold: number; hint: string }> = {
  cpu: { label: 'CPU usage', unit: '%', defaultThreshold: 90, hint: 'Total CPU across all cores' },
  memory: { label: 'Memory usage', unit: '%', defaultThreshold: 90, hint: 'Used RAM (excluding cache)' },
  temperature: { label: 'CPU temperature', unit: '°C', defaultThreshold: 75, hint: 'Pi throttles at 80–85 °C' },
  disk: { label: 'Disk usage (/)', unit: '%', defaultThreshold: 90, hint: 'Root filesystem' },
  swap: { label: 'Swap usage', unit: '%', defaultThreshold: 50, hint: 'Heavy swapping wears SD cards' },
  load: { label: 'Load average (1 min)', unit: '', defaultThreshold: 4, hint: 'Roughly = number of busy cores' },
};

export interface AlertRule {
  id: string;
  name: string;
  metric: AlertMetric;
  op: '>' | '<';
  threshold: number;
  /** Condition must hold this many minutes before alerting. */
  forMinutes: number;
  enabled: boolean;
}

export interface PushTarget {
  /** Expo push token of a phone running the official app. */
  token: string;
  /** That phone's id for this device, so tapping the notification opens it. */
  deviceId: string;
  label: string;
  addedAt: number;
}

export interface AlertChannels {
  /** Native push to OpenPi Manager on these phones (official builds only). */
  push?: { targets: PushTarget[] };
  ntfy?: { server: string; topic: string; token?: string };
  telegram?: { botToken: string; chatId: string };
  webhook?: { url: string; format: 'discord' | 'slack' | 'generic' };
}

export interface AlertConfig {
  version: 1;
  rules: AlertRule[];
  channels: AlertChannels;
  notifyRecovery: boolean;
  /** Re-notify while still firing every N minutes (0 = once). */
  repeatMinutes: number;
}

export const DEFAULT_ALERT_CONFIG: AlertConfig = {
  version: 1,
  rules: [
    { id: 'temp', name: 'High temperature', metric: 'temperature', op: '>', threshold: 75, forMinutes: 2, enabled: true },
    { id: 'cpu', name: 'High CPU', metric: 'cpu', op: '>', threshold: 90, forMinutes: 5, enabled: true },
    { id: 'mem', name: 'Low memory', metric: 'memory', op: '>', threshold: 90, forMinutes: 5, enabled: true },
    { id: 'disk', name: 'Disk almost full', metric: 'disk', op: '>', threshold: 90, forMinutes: 0, enabled: true },
  ],
  channels: {},
  notifyRecovery: true,
  repeatMinutes: 60,
};

export const SCRIPT_DIR = '$HOME/.local/share/pi-manager';
export const SCRIPT_PATH = `${SCRIPT_DIR}/alerts.sh`;
export const CONFIG_PATH = '$HOME/.config/pi-manager/alerts.json';
export const STATE_DIR = '$HOME/.local/state/pi-manager/alerts';
const CRON_LABEL = 'OpenPi Manager alerts';
const CRON_MARK = 'pi-manager/alerts.sh';

// ------------------------------------------------------------ validation

// ASCII only: names end up in HTTP headers (ntfy Title).
const SAFE_NAME = /[^A-Za-z0-9 ._()%-]/g;

export function sanitizeName(name: string): string {
  return name.replace(SAFE_NAME, '').trim().slice(0, 60) || 'Alert';
}

export function validateConfig(c: AlertConfig): string | null {
  for (const r of c.rules) {
    if (!/^[a-z0-9]{1,24}$/.test(r.id)) return `Invalid rule id "${r.id}"`;
    if (!METRICS[r.metric]) return `Unknown metric for "${r.name}"`;
    if (!Number.isFinite(r.threshold)) return `Threshold for "${r.name}" must be a number`;
    if (!Number.isInteger(r.forMinutes) || r.forMinutes < 0 || r.forMinutes > 1440) return `"For" minutes of "${r.name}" must be 0–1440`;
  }
  const { ntfy, telegram, webhook, push } = c.channels;
  for (const t of push?.targets ?? []) {
    if (!/^Expo(nent)?PushToken\[[A-Za-z0-9_-]+\]$/.test(t.token)) return 'Invalid push token';
    if (!/^[A-Za-z0-9-]{1,64}$/.test(t.deviceId)) return 'Invalid push device id';
  }
  if (ntfy) {
    if (!/^https?:\/\/[^\s'"\\]+$/.test(ntfy.server)) return 'ntfy server must be an http(s) URL';
    if (ntfy.token && !/^[A-Za-z0-9_.-]+$/.test(ntfy.token)) return 'ntfy token contains invalid characters';
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(ntfy.topic)) return 'ntfy topic may only contain letters, digits, - and _';
  }
  if (telegram) {
    if (!/^\d+:[A-Za-z0-9_-]+$/.test(telegram.botToken)) return 'Telegram bot token looks wrong (expected 123456:ABC…)';
    if (!/^-?\d+$|^@[A-Za-z0-9_]+$/.test(telegram.chatId)) return 'Telegram chat id must be a number (or @channel)';
  }
  if (webhook && !/^https?:\/\/[^\s'"\\]+$/.test(webhook.url)) return 'Webhook URL must be an http(s) URL';
  if (!Number.isInteger(c.repeatMinutes) || c.repeatMinutes < 0) return 'Repeat interval must be 0 or more minutes';
  return null;
}

export function hasChannel(c: AlertConfig): boolean {
  return !!(c.channels.ntfy || c.channels.telegram || c.channels.webhook || c.channels.push?.targets.length);
}

export function randomTopic(): string {
  const chars = 'abcdefghijkmnpqrstuvwxyz23456789';
  let s = 'pi-';
  for (let i = 0; i < 12; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

// ------------------------------------------------------------ script

const METRIC_SH: Record<AlertMetric, string> = {
  cpu: `cpu_sample() { awk '/^cpu /{print $2+$3+$4+$5+$6+$7+$8+$9, $5+$6}' /proc/stat; }
  set -- $(cpu_sample); t1=$1; i1=$2; sleep 2; set -- $(cpu_sample)
  awk -v a="$t1" -v b="$i1" -v c="$1" -v d="$2" 'BEGIN{dt=c-a; printf "%.1f", (dt>0 ? (1-(d-b)/dt)*100 : 0)}'`,
  memory: `awk '/^MemTotal:/{t=$2} /^MemAvailable:/{a=$2} END{printf "%.1f", (t>0 ? (t-a)/t*100 : 0)}' /proc/meminfo`,
  temperature: `t=$(cat /sys/class/thermal/thermal_zone0/temp 2>/dev/null) || return 1; [ -n "$t" ] || return 1; awk -v t="$t" 'BEGIN{printf "%.1f", t/1000}'`,
  disk: `df -P / | awk 'NR==2{gsub("%","",$5); print $5}'`,
  swap: `awk '/^SwapTotal:/{t=$2} /^SwapFree:/{f=$2} END{printf "%.1f", (t>0 ? (t-f)/t*100 : 0)}' /proc/meminfo`,
  load: `cut -d' ' -f1 /proc/loadavg`,
};

/** Generate the on-device alert script. All user values are shell-quoted. */
export function generateScript(c: AlertConfig, deviceName: string): string {
  const err = validateConfig(c);
  if (err) throw new Error(err);
  const { ntfy, telegram, webhook } = c.channels;
  const pushTargets = c.channels.push?.targets ?? [];
  const rules = c.rules.filter((r) => r.enabled);
  const used = [...new Set(rules.map((r) => r.metric))];

  return `#!/bin/sh
# Generated by OpenPi Manager (https://github.com/gd03champ/open-pi-manager).
# Edit alerts in the app — manual changes to this file will be overwritten.
STATE="${STATE_DIR}"
mkdir -p "$STATE" || exit 1
DEVICE=${q(sanitizeName(deviceName))}
HOST=$(hostname)
NTFY_URL=${q(ntfy ? `${ntfy.server.replace(/\/+$/, '')}/${ntfy.topic}` : '')}
NTFY_TOKEN=${q(ntfy?.token ?? '')}
TG_TOKEN=${q(telegram?.botToken ?? '')}
TG_CHAT=${q(telegram?.chatId ?? '')}
HOOK_URL=${q(webhook?.url ?? '')}
HOOK_FMT=${q(webhook?.format ?? 'generic')}
PUSH_URL=\${PIM_PUSH_URL:-https://exp.host/--/api/v2/push/send}
# "token deviceId" pairs for Expo push (official OpenPi Manager app).
PUSH_TARGETS=${q(pushTargets.map((t) => `${t.token} ${t.deviceId}`).join('\n'))}
NOTIFY_RECOVERY=${c.notifyRecovery ? 1 : 0}
REPEAT_MIN=${Math.max(0, Math.floor(c.repeatMinutes))}
NOW=$(date +%s)

json_escape() { printf '%s' "$1" | sed 's/\\\\/\\\\\\\\/g; s/"/\\\\"/g'; }

notify() { # title message priority(1-5) ntfy-tags emoji  (headers stay ASCII; ntfy renders tags as emoji)
  ok=1
  if ! command -v curl >/dev/null 2>&1; then echo "curl is required for notifications" >&2; return 1; fi
  # Secrets (URLs with tokens, auth headers) go to curl via "-K -" on stdin from the
  # printf builtin, so they never appear in the process list.
  if [ -n "$NTFY_URL" ]; then
    { printf 'url = "%s"\n' "$NTFY_URL"; [ -n "$NTFY_TOKEN" ] && printf 'header = "Authorization: Bearer %s"\n' "$NTFY_TOKEN"; } |
      curl -fsS -m 15 -K - -H "Title: $1" -H "Priority: $3" -H "Tags: $4" -d "$2" >/dev/null || ok=0
  fi
  if [ -n "$TG_TOKEN" ]; then
    printf 'url = "https://api.telegram.org/bot%s/sendMessage"\n' "$TG_TOKEN" |
      curl -fsS -m 15 -K - --data-urlencode "chat_id=$TG_CHAT" --data-urlencode "text=$5 $1
$2" >/dev/null || ok=0
  fi
  if [ -n "$PUSH_TARGETS" ]; then
    t=$(json_escape "$1"); m=$(json_escape "$2")
    prio=default; [ "$3" -ge 4 ] && prio=high
    # The JSON (with the push token) is piped from printf, never passed as an argument.
    printf '%s\n' "$PUSH_TARGETS" | while read -r tok dev; do
      [ -n "$tok" ] || continue
      printf '{"to":"%s","title":"%s","body":"%s","priority":"%s","sound":"default","channelId":"alerts","data":{"type":"alert","deviceId":"%s"}}' "$tok" "$t" "$m" "$prio" "$dev" |
        curl -fsS -m 15 -H "Content-Type: application/json" --data-binary @- "$PUSH_URL" >/dev/null || exit 1
    done || ok=0
  fi
  if [ -n "$HOOK_URL" ]; then
    t=$(json_escape "$5 $1"); m=$(json_escape "$2")
    case "$HOOK_FMT" in
      discord) body="{\\"content\\":\\"**$t**\\\\n$m\\"}" ;;
      slack) body="{\\"text\\":\\"*$t*\\\\n$m\\"}" ;;
      *) body="{\\"title\\":\\"$t\\",\\"message\\":\\"$m\\",\\"host\\":\\"$HOST\\",\\"priority\\":$3}" ;;
    esac
    printf 'url = "%s"\n' "$HOOK_URL" | curl -fsS -m 15 -K - -H "Content-Type: application/json" -d "$body" >/dev/null || ok=0
  fi
  [ "$ok" = 1 ]
}

log_event() { # state id name value
  printf '%s|%s|%s|%s|%s\\n' "$NOW" "$1" "$2" "$3" "$4" >> "$STATE/history.log"
  if [ "$(wc -l < "$STATE/history.log")" -gt 400 ]; then tail -n 300 "$STATE/history.log" > "$STATE/history.tmp" && mv "$STATE/history.tmp" "$STATE/history.log"; fi
}

check() { # id name value op threshold forMinutes unit
  id=$1; name=$2; v=$3; op=$4; thr=$5; dur=$6; unit=$7
  [ -n "$v" ] || return 0
  echo "$v" > "$STATE/$id.value"
  if awk -v v="$v" -v t="$thr" -v o="$op" 'BEGIN{exit !((o==">") ? (v>t) : (v<t))}'; then
    [ -f "$STATE/$id.since" ] || echo "$NOW" > "$STATE/$id.since"
    since=$(cat "$STATE/$id.since")
    [ $((NOW - since)) -ge $((dur * 60)) ] || return 0
    if [ ! -f "$STATE/$id.fired" ]; then
      echo "$NOW" > "$STATE/$id.fired"; echo "$NOW" > "$STATE/$id.notified"
      log_event ALERT "$id" "$name" "$v"
      notify "$DEVICE: $name" "$name: $v$unit (threshold $op $thr$unit) on $HOST" 4 warning "🔥"
    elif [ "$REPEAT_MIN" -gt 0 ] && [ $((NOW - $(cat "$STATE/$id.notified" 2>/dev/null || echo 0))) -ge $((REPEAT_MIN * 60)) ]; then
      echo "$NOW" > "$STATE/$id.notified"
      log_event REMINDER "$id" "$name" "$v"
      notify "$DEVICE: $name (still)" "$name is still $v$unit (threshold $op $thr$unit) on $HOST" 3 hourglass "⏰"
    fi
  else
    rm -f "$STATE/$id.since"
    if [ -f "$STATE/$id.fired" ]; then
      rm -f "$STATE/$id.fired" "$STATE/$id.notified"
      log_event RESOLVED "$id" "$name" "$v"
      [ "$NOTIFY_RECOVERY" = 1 ] && notify "$DEVICE: $name resolved" "$name back to $v$unit on $HOST" 2 white_check_mark "✅"
    fi
  fi
}

${used.map((m) => `metric_${m}() {\n  ${METRIC_SH[m]}\n}`).join('\n')}

if [ "$1" = "--test" ]; then
  notify "$DEVICE: test alert" "Alerts from $HOST are working." 3 bell "🔔" && echo "Test notification sent." || { echo "Sending failed — check your channel settings."; exit 1; }
  exit 0
fi

# Avoid overlapping runs if a check is slow.
LOCK="$STATE/lock"
if ! mkdir "$LOCK" 2>/dev/null; then
  [ $((NOW - $(stat -c %Y "$LOCK" 2>/dev/null || echo 0))) -gt 300 ] && rmdir "$LOCK" 2>/dev/null
  exit 0
fi
trap 'rmdir "$LOCK" 2>/dev/null' EXIT

# PIM_TEST_<metric> overrides a reading (used by the app's test suite only).
${used.map((m) => `V_${m}=\${PIM_TEST_${m}:-$(metric_${m} 2>/dev/null)}`).join('\n')}
${used.map((m) => `[ "$1" = "--values" ] && echo "${m}=$V_${m}"`).join('\n')}
[ "$1" = "--values" ] && exit 0

${rules.map((r) => `check ${q(r.id)} ${q(sanitizeName(r.name))} "$V_${r.metric}" ${q(r.op)} ${q(String(r.threshold))} ${r.forMinutes} ${q(METRICS[r.metric].unit)}`).join('\n')}
date +%s > "$STATE/last_run"
`;
}

// ------------------------------------------------------------ remote ops

export interface AlertEvent {
  at: number;
  state: 'ALERT' | 'REMINDER' | 'RESOLVED';
  ruleId: string;
  name: string;
  value: string;
}

export interface AlertStatus {
  installed: boolean;
  scriptPresent: boolean;
  lastRun: number | null;
  firing: { ruleId: string; since: number; value: string }[];
  values: Record<string, string>;
  history: AlertEvent[];
  config: AlertConfig | null;
  curl: boolean;
}

const STATUS_SCRIPT = `
d="${STATE_DIR}"
echo @@cron; crontab -l 2>/dev/null | grep -c '${CRON_MARK}'
echo @@script; [ -x "${SCRIPT_PATH}" ] && echo yes || echo no
echo @@curl; command -v curl >/dev/null 2>&1 && echo yes || echo no
echo @@last; cat "$d/last_run" 2>/dev/null
echo @@fired; for f in "$d"/*.fired; do [ -f "$f" ] || continue; id=$(basename "$f" .fired); echo "$id|$(cat "$f")|$(cat "$d/$id.value" 2>/dev/null)"; done
echo @@values; for f in "$d"/*.value; do [ -f "$f" ] || continue; echo "$(basename "$f" .value)=$(cat "$f")"; done
echo @@history; tail -n 100 "$d/history.log" 2>/dev/null
echo @@config; base64 -w0 "${CONFIG_PATH}" 2>/dev/null; echo
`;

export function parseStatus(out: string): AlertStatus {
  const sec: Record<string, string[]> = {};
  let cur = '';
  for (const line of out.split('\n')) {
    if (line.startsWith('@@')) {
      cur = line.slice(2).trim();
      sec[cur] = [];
    } else if (cur && line.trim()) sec[cur].push(line.trim());
  }
  let config: AlertConfig | null = null;
  const b64 = sec.config?.[0];
  if (b64) {
    try {
      config = { ...DEFAULT_ALERT_CONFIG, ...JSON.parse(fromBase64(b64)) };
    } catch {
      config = null;
    }
  }
  const values: Record<string, string> = {};
  for (const l of sec.values ?? []) {
    const [k, v] = l.split('=');
    values[k] = v ?? '';
  }
  return {
    installed: Number(sec.cron?.[0]) > 0,
    scriptPresent: sec.script?.[0] === 'yes',
    curl: sec.curl?.[0] === 'yes',
    lastRun: sec.last?.[0] ? Number(sec.last[0]) * 1000 : null,
    firing: (sec.fired ?? []).map((l) => {
      const [ruleId, since, value] = l.split('|');
      return { ruleId, since: Number(since) * 1000, value: value ?? '' };
    }),
    values,
    history: (sec.history ?? [])
      .map((l) => {
        const [at, state, ruleId, name, value] = l.split('|');
        return { at: Number(at) * 1000, state: state as AlertEvent['state'], ruleId, name, value };
      })
      .filter((e) => Number.isFinite(e.at))
      .reverse(),
    config,
  };
}

export async function getAlertStatus(conn: Connection): Promise<AlertStatus> {
  return parseStatus(await conn.text(STATUS_SCRIPT, { tag: 'alerts.status' }));
}

async function writeFile(conn: Connection, path: string, content: string, mode: string) {
  // path contains $HOME so it is intentionally double-quoted, not q()'d.
  await conn.run(`mkdir -p "$(dirname "${path}")" && printf %s ${q(toBase64(content))} | base64 -d > "${path}" && chmod ${mode} "${path}"`, {
    tag: 'alerts.write',
  });
}

/** Write config + script and make sure the cron entry exists. */
export async function installAlerts(conn: Connection, config: AlertConfig, deviceName: string) {
  const script = generateScript(config, deviceName);
  await writeFile(conn, CONFIG_PATH, JSON.stringify(config, null, 2), '600');
  await writeFile(conn, SCRIPT_PATH, script, '700');
  const text = await readCrontab(conn, 'user');
  const lines = parseCrontab(text).filter((l) => !(l.kind === 'job' && l.command.includes(CRON_MARK)));
  lines.push({ kind: 'job', schedule: '* * * * *', command: `"${SCRIPT_PATH}" >/dev/null 2>&1`, enabled: true, label: CRON_LABEL });
  await writeCrontab(conn, 'user', serializeCrontab(lines), text);
}

/** Remove the cron entry (keeps config/history so re-enabling is instant). */
export async function disableAlerts(conn: Connection) {
  const text = await readCrontab(conn, 'user');
  const lines = parseCrontab(text).filter((l) => !(l.kind === 'job' && l.command.includes(CRON_MARK)));
  await writeCrontab(conn, 'user', serializeCrontab(lines), text);
}

export async function sendTestAlert(conn: Connection): Promise<string> {
  const r = await conn.run(`"${SCRIPT_PATH}" --test`, { tag: 'alerts.test', check: false, timeoutMs: 45000 });
  if (r.code !== 0) throw new Error(r.output.trim() || 'Sending the test notification failed');
  return r.output.trim();
}

/** Run the checks once right now (also refreshes current values). */
export async function runAlertCheck(conn: Connection): Promise<void> {
  await conn.run(`"${SCRIPT_PATH}"`, { tag: 'alerts.run', check: false, timeoutMs: 60000 });
}

export async function clearAlertHistory(conn: Connection) {
  await conn.run(`rm -f "${STATE_DIR}/history.log"`, { tag: 'alerts.clear' });
}
