import { Ionicons } from '@expo/vector-icons';
import { Href, router, Stack } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';

import { ActionTile, BigNumber, BoardCard, DotBars, DotProgress, Led, SilkChip, SwipeButton, TickGauge, TwoTone } from '../../../components/board';
import { actionSheet, confirm, toast, toastError } from '../../../components/dialogs';
import { Text } from '../../../components/Text';
import { ErrorBanner, IconButton, IconName, InfoBanner, ListCard, ListItem, Loading, Muted, Row, Screen, SectionLabel } from '../../../components/ui';
import { useCurrentDevice, useRemote, withConnection } from '../../../lib/hooks';
import { getAlertStatus } from '../../../lib/pi/alerts';
import { cpuPercent, decodeThrottled, getMetrics, getSystemInfo, Metrics, reboot, shutdown } from '../../../lib/pi/system';
import { formatBytes, formatDuration } from '../../../lib/shell';
import { disconnect } from '../../../lib/ssh/manager';
import { useAppStore } from '../../../lib/store/appStore';
import { radius, spacing, useTheme } from '../../../theme';

const HISTORY = 48;

interface Sample {
  cpu: number;
  temp: number;
  rxRate: number;
  txRate: number;
  at: number;
}

const TOOLS: { key: string; label: string; icon: IconName; hint: string }[] = [
  { key: 'files', label: 'Files', icon: 'folder-open-outline', hint: 'Browse, edit, upload & download' },
  { key: 'processes', label: 'Processes', icon: 'pulse-outline', hint: 'Live top-style monitor' },
  { key: 'docker', label: 'Docker', icon: 'cube-outline', hint: 'Containers, stacks & images' },
  { key: 'services', label: 'Services', icon: 'cog-outline', hint: 'systemd units & logs' },
  { key: 'alerts', label: 'Alerts', icon: 'notifications-outline', hint: 'Notify on temp, CPU, memory, disk' },
  { key: 'cron', label: 'Schedules', icon: 'calendar-outline', hint: 'Cron jobs & systemd timers' },
  { key: 'packages', label: 'Updates', icon: 'cloud-download-outline', hint: 'apt upgrades & packages' },
  { key: 'network', label: 'Network', icon: 'wifi-outline', hint: 'Interfaces, Wi-Fi, ping' },
  { key: 'gpio', label: 'GPIO', icon: 'hardware-chip-outline', hint: '40-pin header control' },
  { key: 'logs', label: 'Logs', icon: 'document-text-outline', hint: 'Journal & kernel messages' },
  { key: 'commands', label: 'Commands', icon: 'flash-outline', hint: 'Saved snippets' },
  { key: 'config', label: 'Board config', icon: 'options-outline', hint: 'Interfaces, hostname, config.txt' },
];

/** Average history into `n` buckets for the dot-matrix chart. */
function buckets(values: number[], n: number): number[] {
  if (values.length === 0) return Array(n).fill(0);
  const out: number[] = [];
  const size = Math.max(1, Math.floor(values.length / n));
  const start = Math.max(0, values.length - size * n);
  for (let i = 0; i < n; i++) {
    const slice = values.slice(start + i * size, start + (i + 1) * size);
    out.push(slice.length ? slice.reduce((a, b) => a + b, 0) / slice.length : 0);
  }
  return out;
}

export default function Dashboard() {
  const t = useTheme();
  const { id, device, status, error: connError } = useCurrentDevice();
  const settings = useAppStore((s) => s.settings);
  const markSeen = useAppStore((s) => s.markSeen);

  const info = useRemote(getSystemInfo);
  const metrics = useRemote(getMetrics, [], { intervalMs: settings.pollIntervalMs });
  const alerts = useRemote(getAlertStatus, [], { intervalMs: 60000 });

  const prev = useRef<Metrics | undefined>(undefined);
  const [history, setHistory] = useState<Sample[]>([]);
  const [current, setCurrent] = useState<{ cpu: number; cores: number[] }>({ cpu: 0, cores: [] });
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (info.data?.model) markSeen(id, info.data.model);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info.data?.model]);

  useEffect(() => {
    const m = metrics.data;
    if (!m) return;
    const p = prev.current;
    const cpu = cpuPercent(p?.cpu, m.cpu);
    const cores = m.cores.map((c, i) => cpuPercent(p?.cores[i], c));
    const dt = p ? (m.timestamp - p.timestamp) / 1000 : 0;
    const rxRate = p && dt > 0 ? Math.max(0, (m.netRxBytes - p.netRxBytes) / dt) : 0;
    const txRate = p && dt > 0 ? Math.max(0, (m.netTxBytes - p.netTxBytes) / dt) : 0;
    if (p) {
      setCurrent({ cpu, cores });
      setHistory((h) => [...h.slice(-(HISTORY - 1)), { cpu, temp: m.tempC ?? 0, rxRate, txRate, at: m.timestamp }]);
    }
    prev.current = m;
  }, [metrics.data]);

  if (!device) return <Loading label="Board not found" />;

  const m = metrics.data;
  const memUsedKb = m ? m.memTotalKb - m.memAvailableKb : 0;
  const memPct = m && m.memTotalKb ? (memUsedKb / m.memTotalKb) * 100 : 0;
  const diskPct = m && m.diskTotalKb ? (m.diskUsedKb / m.diskTotalKb) * 100 : 0;
  const swapPct = m && m.swapTotalKb ? ((m.swapTotalKb - m.swapFreeKb) / m.swapTotalKb) * 100 : 0;
  const throttled = decodeThrottled(m?.throttled ?? null);
  const last = history[history.length - 1];
  const online = status === 'connected';
  const f = settings.temperatureUnit === 'F';
  const toUnit = (c: number) => (f ? (c * 9) / 5 + 32 : c);
  const tempNow = m?.tempC ?? null;
  const tempDelta = history.length > 3 && tempNow !== null ? toUnit(tempNow) - toUnit(history[0].temp) : null;

  // The headline reads the board's state like a sentence.
  const [h1, h2] = !online
    ? status === 'connecting'
      ? ['Waking', 'the board…']
      : ['Board is', 'unreachable']
    : throttled.now.length
      ? ['Power', 'needs attention']
      : (tempNow ?? 0) >= 75
        ? ['Running', 'hot']
        : current.cpu >= 85
          ? ['Working', 'hard']
          : ['All systems', 'nominal'];

  const power = async (kind: 'reboot' | 'shutdown') => {
    if (kind === 'shutdown') {
      const ok = await confirm({ title: `Shut down ${device.name}?`, message: "You'll need physical access (or a smart plug) to turn it back on.", confirmText: 'Shut down', destructive: true });
      if (!ok) return;
    }
    setBusy(kind);
    try {
      await withConnection(device, (c) => (kind === 'reboot' ? reboot(c) : shutdown(c)));
      toast(kind === 'reboot' ? 'Rebooting…' : 'Shutting down…', 'success');
      disconnect(device.id);
      router.back();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(null);
    }
  };

  const refresh = async () => {
    await Promise.all([info.refresh(), metrics.refresh(), alerts.refresh()]);
  };

  const openTool = (key: string) => router.push(`/device/${id}/${key}` as Href);
  const moreTools = () => actionSheet(TOOLS.map((tool) => ({ label: tool.label, icon: tool.icon, onPress: () => openTool(tool.key) })), device.name);

  const cpuBars = buckets(
    history.map((h) => h.cpu),
    8
  );
  const span = history.length > 1 ? Math.round((history[history.length - 1].at - history[0].at) / 1000) : 0;
  const barLabels = cpuBars.map((_, i) => (i === cpuBars.length - 1 ? 'now' : span ? `-${Math.round((span * (cpuBars.length - 1 - i)) / cpuBars.length)}s` : ''));
  const loadError = info.error ?? (m ? undefined : metrics.error);
  const soc = info.data?.model.match(/Pi 5/) ? 'BCM2712' : info.data?.model.match(/Pi 4|Pi 400/) ? 'BCM2711' : info.data?.model.match(/Pi 3|Zero 2/) ? 'BCM2837' : info.data?.arch.toUpperCase() ?? 'SOC';

  return (
    <>
      <Stack.Screen
        options={{
          title: device.name,
          headerRight: () => (
            <Row gap={8}>
              <IconButton filled icon="create-outline" size={18} onPress={() => router.push({ pathname: '/device-form', params: { id } })} accessibilityLabel="Edit board" />
            </Row>
          ),
        }}
      />
      <Screen refreshing={info.refreshing || metrics.refreshing} onRefresh={refresh}>
        <TwoTone first={h1} second={h2} />
        <Row style={{ flexWrap: 'wrap', marginTop: spacing.md, marginBottom: spacing.lg }} gap={8}>
          <Pill led={online ? t.primary : status === 'connecting' ? t.warning : t.danger} label={online ? 'Online' : status === 'connecting' ? 'Connecting' : 'Offline'} />
          {m && <Pill icon="time-outline" label={`up ${formatDuration(m.uptimeSec)}`} />}
          {m?.ips[0] && <Pill icon="globe-outline" label={m.ips[0]} />}
          {device.demo && <Pill icon="flask-outline" label="Simulated" />}
        </Row>

        {loadError ? <ErrorBanner error={loadError ?? connError} onRetry={refresh} /> : null}
        {status === 'connecting' && !m && <Loading label={`Connecting to ${device.host}…`} />}
        {!!alerts.data?.firing.length && (
          <Pressable onPress={() => openTool('alerts')}>
            <InfoBanner color={t.danger} icon="flame">
              {alerts.data.firing.length} active alert{alerts.data.firing.length === 1 ? '' : 's'}: {alerts.data.firing.map((x) => alerts.data?.config?.rules.find((r) => r.id === x.ruleId)?.name ?? x.ruleId).join(', ')}
            </InfoBanner>
          </Pressable>
        )}
        {throttled.now.length > 0 && (
          <InfoBanner color={t.danger} icon="flash">
            {throttled.now.join(', ')} right now. Check the power supply and cooling.
          </InfoBanner>
        )}

        {/* Hero PCB */}
        <BoardCard onPress={() => openTool('processes')}>
          <SilkChip label="SoC temperature" led={tempNow === null ? t.boardMuted : tempNow >= 75 ? t.danger : t.primary} />
          <View style={{ marginTop: 18 }}>
            <BigNumber value={tempNow === null ? null : toUnit(tempNow)} unit={f ? '°F' : '°C'} size={54} color={t.boardText} mutedColor={t.boardMuted} />
          </View>
          <Row style={{ marginTop: 8 }} gap={8}>
            {tempDelta !== null && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill, backgroundColor: tempDelta > 0.5 ? '#E5484D33' : '#22B35E33' }}>
                <Ionicons name={tempDelta > 0 ? 'trending-up' : 'trending-down'} size={13} color={tempDelta > 0.5 ? '#FF8A8D' : '#6BE39A'} />
                <Text style={{ color: tempDelta > 0.5 ? '#FF8A8D' : '#6BE39A', fontSize: 12, fontWeight: '600' }}>
                  {tempDelta > 0 ? '+' : ''}
                  {tempDelta.toFixed(1)}° this session
                </Text>
              </View>
            )}
            {m?.voltage && <Text style={{ color: t.boardMuted, fontSize: 12 }}>{m.voltage.toFixed(2)} V core</Text>}
          </Row>
          <Row style={{ justifyContent: 'space-between', marginTop: 22 }}>
            <Text style={{ color: t.boardMuted, fontSize: 11, fontFamily: t.mono, letterSpacing: 1.2 }}>
              {soc} · {info.data?.cores ?? '–'} CORES{m?.cpuFreqMhz ? ` · ${(m.cpuFreqMhz / 1000).toFixed(1)} GHZ` : ''}
            </Text>
            <Row gap={6}>
              <Led color={online ? t.primary : t.boardMuted} size={6} />
              <Text style={{ color: t.boardText, fontSize: 11, fontFamily: t.mono, letterSpacing: 1.2 }}>{online ? 'LIVE' : 'IDLE'}</Text>
            </Row>
          </Row>
        </BoardCard>

        {/* Quick actions */}
        <Row style={{ marginTop: spacing.lg }} gap={spacing.sm + 2}>
          <ActionTile icon="terminal" label="Terminal" accent onPress={() => openTool('terminal')} />
          <ActionTile icon="folder-open-outline" label="Files" onPress={() => openTool('files')} />
          <ActionTile icon="cube-outline" label="Docker" onPress={() => openTool('docker')} />
          <ActionTile icon="apps-outline" label="More" onPress={moreTools} />
        </Row>

        {m && (
          <>
            {/* Bento */}
            <Row style={{ marginTop: spacing.lg, alignItems: 'stretch' }} gap={spacing.sm + 2}>
              <Pressable onPress={() => openTool('processes')} style={[{ flex: 1, borderRadius: radius.lg, backgroundColor: t.surface, alignItems: 'center', justifyContent: 'center', paddingVertical: spacing.lg }, !t.dark && t.shadowSoft]}>
                <TickGauge value={current.cpu} size={128}>
                  <View style={{ width: 62, height: 62, borderRadius: 31, backgroundColor: t.ink, alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={{ color: t.inkText, fontSize: 17, fontWeight: '600', fontVariant: ['tabular-nums'] }}>{Math.round(current.cpu)}%</Text>
                  </View>
                </TickGauge>
                <Text style={{ color: t.textMuted, fontSize: 12, marginTop: 10 }}>CPU · load {m.load[0].toFixed(2)}</Text>
              </Pressable>
              <View style={{ flex: 1, gap: spacing.sm + 2 }}>
                <View style={[{ flex: 1, borderRadius: radius.lg, backgroundColor: t.surface, padding: spacing.md + 2 }, !t.dark && t.shadowSoft]}>
                  <Text style={{ color: t.textMuted, fontSize: 12 }}>Memory</Text>
                  <Text style={{ color: t.text, fontSize: 22, fontWeight: '600', letterSpacing: -0.6, marginTop: 2, fontVariant: ['tabular-nums'] }}>
                    {formatBytes(memUsedKb * 1024)}
                    <Text style={{ color: t.textMuted, fontSize: 15 }}> /{formatBytes(m.memTotalKb * 1024, 0)}</Text>
                  </Text>
                  <View style={{ marginTop: 10 }}>
                    <DotProgress value={memPct} count={16} size={6} color={memPct > 85 ? t.danger : t.ink} />
                  </View>
                </View>
                <Pressable onPress={() => openTool('files')} style={{ flex: 1, borderRadius: radius.lg, backgroundColor: t.dark ? t.surfaceAlt : t.ink, padding: spacing.md + 2 }}>
                  <Text style={{ color: t.dark ? t.textMuted : '#FFFFFF88', fontSize: 12 }}>Storage</Text>
                  <Row style={{ justifyContent: 'space-between', marginTop: 2 }}>
                    <Text style={{ color: t.dark ? t.text : '#fff', fontSize: 22, fontWeight: '600', letterSpacing: -0.6, fontVariant: ['tabular-nums'] }}>{Math.round(diskPct)}%</Text>
                    <Text style={{ color: t.dark ? t.textMuted : '#FFFFFF88', fontSize: 12 }}>{formatBytes((m.diskTotalKb - m.diskUsedKb) * 1024, 0)} free</Text>
                  </Row>
                  <View style={{ marginTop: 10 }}>
                    <DotProgress value={diskPct} count={16} size={6} color={diskPct > 90 ? t.danger : t.primary} onBoard />
                  </View>
                </Pressable>
              </View>
            </Row>

            {/* CPU activity */}
            <View style={[{ marginTop: spacing.lg, borderRadius: radius.lg, backgroundColor: t.surface, padding: spacing.lg }, !t.dark && t.shadowSoft]}>
              <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: spacing.lg }}>
                <View>
                  <Text style={{ color: t.textMuted, fontSize: 12 }}>CPU activity</Text>
                  <Text style={{ color: t.text, fontSize: 22, fontWeight: '600', letterSpacing: -0.6, marginTop: 2, fontVariant: ['tabular-nums'] }}>
                    {Math.round(current.cpu)}
                    <Text style={{ color: t.textMuted }}>%</Text>
                  </Text>
                </View>
                <View style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill, backgroundColor: t.bg }}>
                  <Text style={{ color: t.text, fontSize: 12, fontWeight: '500' }}>
                    ↓ {formatBytes(last?.rxRate ?? 0, 0)}/s · ↑ {formatBytes(last?.txRate ?? 0, 0)}/s
                  </Text>
                </View>
              </Row>
              <DotBars values={cpuBars} labels={barLabels} rows={9} />
              {current.cores.length > 1 && (
                <Row style={{ marginTop: spacing.lg, justifyContent: 'space-between' }}>
                  <Text style={{ color: t.textMuted, fontSize: 12 }}>Cores</Text>
                  <Row gap={10}>
                    {current.cores.map((c, i) => (
                      <Text key={i} style={{ color: c > 80 ? t.danger : t.text, fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'] }}>
                        {Math.round(c)}%
                      </Text>
                    ))}
                  </Row>
                </Row>
              )}
            </View>
          </>
        )}

        {/* Tools */}
        <SectionLabel right={<Pressable onPress={moreTools}><Muted style={{ fontSize: 13 }}>See all</Muted></Pressable>}>Manage</SectionLabel>
        <ListCard>
          {TOOLS.slice(0, 6).map((tool) => (
            <ListItem key={tool.key} icon={tool.icon} title={tool.label} subtitle={tool.hint} chevron onPress={() => openTool(tool.key)} />
          ))}
        </ListCard>

        {/* System sheet */}
        {m && info.data && (
          <View style={{ marginTop: spacing.xl, borderRadius: radius.xl, backgroundColor: '#101411', padding: spacing.lg }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={{ color: '#F3F7F2', fontSize: 22, fontWeight: '600', letterSpacing: -0.6 }}>
                System <Text style={{ color: '#6E7B72' }}>health</Text>
              </Text>
              <Text style={{ color: '#6E7B72', fontSize: 11, fontFamily: t.mono }}>{info.data.hostname}</Text>
            </Row>
            <View style={{ marginTop: spacing.lg, gap: spacing.lg }}>
              <HealthBar label="Memory" value={memPct} detail={`${formatBytes(memUsedKb * 1024)} / ${formatBytes(m.memTotalKb * 1024, 0)}`} />
              {m.swapTotalKb > 0 && <HealthBar label="Swap" value={swapPct} detail={`${formatBytes((m.swapTotalKb - m.swapFreeKb) * 1024)} / ${formatBytes(m.swapTotalKb * 1024, 0)}`} />}
              <HealthBar label="Storage /" value={diskPct} detail={`${formatBytes(m.diskUsedKb * 1024)} / ${formatBytes(m.diskTotalKb * 1024, 0)}`} />
              {tempNow !== null && <HealthBar label="Temperature" value={(tempNow / 85) * 100} detail={`${toUnit(tempNow).toFixed(1)}° of ${f ? '185°F' : '85°C'} limit`} />}
            </View>
            <View style={{ marginTop: spacing.lg, flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {[info.data.model.replace(/ Rev [\d.]+$/, ''), info.data.os.replace(/^Debian GNU\/Linux/, 'Debian'), `kernel ${info.data.kernel.split('-')[0]}`, `${m.processes} processes`].map((x) => (
                <View key={x} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: '#FFFFFF12' }}>
                  <Text style={{ color: '#C9D5CC', fontSize: 12 }}>{x}</Text>
                </View>
              ))}
            </View>
          </View>
        )}

        {/* Power */}
        <SectionLabel>Power</SectionLabel>
        <SwipeButton label={busy === 'reboot' ? 'Rebooting…' : 'Swipe to reboot'} icon="refresh" onConfirm={() => power('reboot')} disabled={!!busy} />
        <View style={{ height: spacing.sm + 2 }} />
        <SwipeButton label={busy === 'shutdown' ? 'Shutting down…' : 'Swipe to shut down'} icon="power" color={t.danger} onConfirm={() => power('shutdown')} disabled={!!busy} />
      </Screen>
    </>
  );
}

function HealthBar({ label, value, detail }: { label: string; value: number; detail: string }) {
  const pct = Math.max(0, Math.min(100, value));
  const color = pct > 85 ? '#E5484D' : pct > 70 ? '#E08A1E' : '#34D27A';
  return (
    <View>
      <Row style={{ justifyContent: 'space-between' }}>
        <Text style={{ color: '#E7EEE8', fontSize: 14, fontWeight: '500' }}>{label}</Text>
        <Text style={{ color: '#E7EEE8', fontSize: 13, fontVariant: ['tabular-nums'] }}>
          {detail.split(' / ')[0]}
          {detail.includes(' / ') && <Text style={{ color: '#6E7B72' }}> / {detail.split(' / ')[1]}</Text>}
        </Text>
      </Row>
      <View style={{ height: 4, borderRadius: 2, backgroundColor: '#FFFFFF14', marginTop: 8, overflow: 'hidden' }}>
        <View style={{ width: `${pct}%`, height: 4, borderRadius: 2, backgroundColor: color }} />
      </View>
    </View>
  );
}

function Pill({ icon, label, led }: { icon?: IconName; label: string; led?: string }) {
  const t = useTheme();
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.pill, backgroundColor: t.surface }, !t.dark && t.shadowSoft]}>
      {led ? <Led color={led} size={6} /> : icon ? <Ionicons name={icon} size={13} color={t.text} /> : null}
      <Text style={{ color: t.text, fontSize: 12, fontWeight: '500' }}>{label}</Text>
    </View>
  );
}
