import { Ionicons } from '@expo/vector-icons';
import { Href, router, Stack } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { Pressable, useWindowDimensions, View } from 'react-native';

import { AutoSparkline, Bar, levelColor } from '../../../components/charts';
import { confirm, toast, toastError } from '../../../components/dialogs';
import { Text } from '../../../components/Text';
import { Badge, Button, Card, ErrorBanner, IconButton, IconName, InfoBanner, KeyValue, Loading, Muted, PageHeader, Row, Screen, SectionLabel } from '../../../components/ui';
import { useCurrentDevice, useRemote, withConnection } from '../../../lib/hooks';
import { getAlertStatus } from '../../../lib/pi/alerts';
import { cpuPercent, decodeThrottled, getMetrics, getSystemInfo, Metrics, reboot, shutdown } from '../../../lib/pi/system';
import { formatBytes, formatDuration } from '../../../lib/shell';
import { disconnect } from '../../../lib/ssh/manager';
import { useAppStore } from '../../../lib/store/appStore';
import { radius, spacing, useTheme } from '../../../theme';

const HISTORY = 40;

interface Sample {
  cpu: number;
  temp: number;
  rxRate: number;
  txRate: number;
}

const TOOLS: { key: string; label: string; icon: IconName }[] = [
  { key: 'terminal', label: 'Terminal', icon: 'terminal-outline' },
  { key: 'files', label: 'Files', icon: 'folder-open-outline' },
  { key: 'processes', label: 'Processes', icon: 'pulse-outline' },
  { key: 'docker', label: 'Docker', icon: 'cube-outline' },
  { key: 'services', label: 'Services', icon: 'cog-outline' },
  { key: 'alerts', label: 'Alerts', icon: 'notifications-outline' },
  { key: 'cron', label: 'Schedules', icon: 'calendar-outline' },
  { key: 'packages', label: 'Updates', icon: 'cloud-download-outline' },
  { key: 'network', label: 'Network', icon: 'wifi-outline' },
  { key: 'gpio', label: 'GPIO', icon: 'hardware-chip-outline' },
  { key: 'logs', label: 'Logs', icon: 'document-text-outline' },
  { key: 'commands', label: 'Commands', icon: 'flash-outline' },
  { key: 'config', label: 'Settings', icon: 'options-outline' },
];

function ToolGrid({ deviceId }: { deviceId: string }) {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const cols = width > 700 ? 6 : 4;
  const gap = spacing.sm;
  const size = (Math.min(width, 900) - spacing.lg * 2 - gap * (cols - 1)) / cols;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap, rowGap: spacing.lg }}>
      {TOOLS.map((tool) => (
        <Pressable key={tool.key} onPress={() => router.push(`/device/${deviceId}/${tool.key}` as Href)} style={({ pressed }) => [{ width: size, alignItems: 'center' }, pressed && { opacity: 0.6 }]}>
          <View style={{ width: 56, height: 56, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: t.surfaceAlt }}>
            <Ionicons name={tool.icon} size={24} color={t.text} />
          </View>
          <Text style={{ color: t.text, fontSize: 13, marginTop: 8, fontWeight: '500' }} numberOfLines={1}>
            {tool.label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

/** A single headline metric: label, big number, context line and a bar or chart. */
function StatTile({ label, value, sub, pct, history, color, onPress }: { label: string; value: string; sub?: string; pct?: number; history?: number[]; color: string; onPress?: () => void }) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={({ pressed }) => [{ flex: 1, minWidth: '45%', borderRadius: radius.lg, borderWidth: 1, borderColor: t.border, padding: spacing.md + 4, backgroundColor: t.surface }, pressed && { backgroundColor: t.surfaceAlt }]}>
      <Text style={{ color: t.textMuted, fontSize: 14, fontWeight: '500' }}>{label}</Text>
      <Text style={{ color: t.text, fontSize: 28, lineHeight: 34, fontWeight: '600', marginTop: 4, letterSpacing: -0.5, fontVariant: ['tabular-nums'] }}>{value}</Text>
      {!!sub && (
        <Text numberOfLines={1} style={{ color: t.textMuted, fontSize: 13, marginTop: 2 }}>
          {sub}
        </Text>
      )}
      <View style={{ marginTop: 12 }}>
        {history && history.length > 1 ? <AutoSparkline data={history} color={color} height={32} min={0} max={label === 'Temperature' ? 90 : 100} /> : <Bar value={pct ?? 0} color={color} height={5} />}
      </View>
    </Pressable>
  );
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
      setHistory((h) => [...h.slice(-(HISTORY - 1)), { cpu, temp: m.tempC ?? 0, rxRate, txRate }]);
    }
    prev.current = m;
  }, [metrics.data]);

  if (!device) return <Loading label="Device not found" />;

  const m = metrics.data;
  const memPct = m && m.memTotalKb ? ((m.memTotalKb - m.memAvailableKb) / m.memTotalKb) * 100 : 0;
  const diskPct = m && m.diskTotalKb ? (m.diskUsedKb / m.diskTotalKb) * 100 : 0;
  const tempDisplay = (c: number | null) => (c === null ? '—' : settings.temperatureUnit === 'F' ? `${Math.round((c * 9) / 5 + 32)}°F` : `${c.toFixed(1)}°C`);
  const throttled = decodeThrottled(m?.throttled ?? null);
  const last = history[history.length - 1];
  const online = status === 'connected';

  const power = async (kind: 'reboot' | 'shutdown') => {
    const ok = await confirm({
      title: kind === 'reboot' ? `Reboot ${device.name}?` : `Shut down ${device.name}?`,
      message: kind === 'shutdown' ? "You'll need physical access (or a smart plug) to turn it back on." : 'The Pi will be unavailable for about a minute.',
      confirmText: kind === 'reboot' ? 'Reboot' : 'Shut down',
      destructive: true,
    });
    if (!ok) return;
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

  const loadError = info.error ?? (m ? undefined : metrics.error);
  const subtitle = info.data ? [info.data.model.replace(/ Rev [\d.]+$/, ''), info.data.os.replace(/^Debian GNU\/Linux/, 'Debian')].filter(Boolean).join(' · ') : `${device.username}@${device.host}`;

  return (
    <>
      <Stack.Screen
        options={{
          title: '',
          headerRight: () => (
            <Row gap={8}>
              <IconButton icon="terminal-outline" onPress={() => router.push(`/device/${id}/terminal`)} accessibilityLabel="Terminal" />
              <IconButton icon="create-outline" onPress={() => router.push({ pathname: '/device-form', params: { id } })} accessibilityLabel="Edit device" />
            </Row>
          ),
        }}
      />
      <Screen refreshing={info.refreshing || metrics.refreshing} onRefresh={refresh}>
        <PageHeader title={device.name} subtitle={subtitle} />
        <Row style={{ flexWrap: 'wrap', marginTop: -spacing.md, marginBottom: spacing.xl }} gap={8}>
          <Pill icon="ellipse" iconColor={online ? t.success : status === 'connecting' ? t.warning : t.danger} label={online ? 'Online' : status === 'connecting' ? 'Connecting' : 'Offline'} />
          {m && <Pill icon="time-outline" label={`Up ${formatDuration(m.uptimeSec)}`} />}
          {m?.ips[0] && <Pill icon="globe-outline" label={m.ips[0]} />}
          {device.demo && <Pill icon="play-outline" label="Demo" />}
        </Row>

        {loadError ? <ErrorBanner error={loadError ?? connError} onRetry={refresh} /> : null}
        {status === 'connecting' && !m && <Loading label={`Connecting to ${device.host}…`} />}

        {!!alerts.data?.firing.length && (
          <Pressable onPress={() => router.push(`/device/${id}/alerts`)}>
            <InfoBanner color={t.danger} icon="flame">
              {alerts.data.firing.length} active alert{alerts.data.firing.length === 1 ? '' : 's'}:{' '}
              {alerts.data.firing.map((f) => alerts.data?.config?.rules.find((r) => r.id === f.ruleId)?.name ?? f.ruleId).join(', ')}
            </InfoBanner>
          </Pressable>
        )}
        {throttled.now.length > 0 && (
          <InfoBanner color={t.danger} icon="flash">
            {throttled.now.join(', ')} right now. Check the power supply and cooling.
          </InfoBanner>
        )}
        {throttled.now.length === 0 && throttled.past.length > 0 && (
          <InfoBanner color={t.warning} icon="warning-outline">
            Since boot: {throttled.past.join(', ').toLowerCase()} occurred.
          </InfoBanner>
        )}

        {m && (
          <>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md }}>
              <StatTile
                label="CPU"
                value={`${Math.round(current.cpu)}%`}
                sub={m.cpuFreqMhz ? `${(m.cpuFreqMhz / 1000).toFixed(2)} GHz · load ${m.load[0].toFixed(2)}` : `load ${m.load[0].toFixed(2)}`}
                history={history.map((h) => h.cpu)}
                color={t.primary}
                onPress={() => router.push(`/device/${id}/processes`)}
              />
              <StatTile
                label="Temperature"
                value={tempDisplay(m.tempC)}
                sub={m.voltage ? `${m.voltage.toFixed(2)} V core` : 'SoC'}
                history={m.tempC !== null ? history.map((h) => h.temp) : undefined}
                pct={m.tempC ?? 0}
                color={m.tempC === null ? t.textFaint : levelColor(m.tempC, t, 65, 80)}
              />
              <StatTile
                label="Memory"
                value={`${Math.round(memPct)}%`}
                sub={`${formatBytes((m.memTotalKb - m.memAvailableKb) * 1024)} of ${formatBytes(m.memTotalKb * 1024, 0)}`}
                pct={memPct}
                color={levelColor(memPct, t)}
              />
              <StatTile
                label="Storage"
                value={`${Math.round(diskPct)}%`}
                sub={`${formatBytes((m.diskTotalKb - m.diskUsedKb) * 1024)} free`}
                pct={diskPct}
                color={levelColor(diskPct, t)}
                onPress={() => router.push(`/device/${id}/files`)}
              />
            </View>

            <Card flat style={{ marginTop: spacing.md }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text style={{ color: t.textMuted, fontSize: 14, fontWeight: '500' }}>Network</Text>
                <Text style={{ color: t.text, fontSize: 14, fontWeight: '600', fontVariant: ['tabular-nums'] }}>
                  ↓ {formatBytes(last?.rxRate ?? 0)}/s · ↑ {formatBytes(last?.txRate ?? 0)}/s
                </Text>
              </Row>
              <View style={{ marginTop: 10 }}>
                <AutoSparkline data={history.length > 1 ? history.map((h) => h.rxRate) : [0, 0]} color={t.info} height={40} />
              </View>
              {current.cores.length > 1 && (
                <View style={{ marginTop: spacing.lg, gap: 8 }}>
                  <Text style={{ color: t.textMuted, fontSize: 14, fontWeight: '500' }}>Cores</Text>
                  <Row gap={10}>
                    {current.cores.map((c, i) => (
                      <View key={i} style={{ flex: 1 }}>
                        <Bar value={c} height={5} />
                        <Text style={{ color: t.textFaint, fontSize: 11, marginTop: 4, textAlign: 'center', fontVariant: ['tabular-nums'] }}>{Math.round(c)}%</Text>
                      </View>
                    ))}
                  </Row>
                </View>
              )}
            </Card>
          </>
        )}

        <SectionLabel>Manage</SectionLabel>
        <ToolGrid deviceId={id} />

        {info.data && (
          <>
            <SectionLabel>About this device</SectionLabel>
            <View>
              <KeyValue label="Hostname" value={info.data.hostname} />
              <KeyValue label="Model" value={info.data.model} />
              <KeyValue label="System" value={info.data.os} />
              <KeyValue label="Kernel" value={`${info.data.kernel} · ${info.data.arch}`} />
              {m && <KeyValue label="Addresses" value={m.ips.slice(0, 3).join(', ') || device.host} />}
              {m && <KeyValue label="Processes" value={String(m.processes)} />}
              {m && m.swapTotalKb > 0 && <KeyValue label="Swap used" value={`${formatBytes((m.swapTotalKb - m.swapFreeKb) * 1024)} of ${formatBytes(m.swapTotalKb * 1024, 0)}`} />}
            </View>
          </>
        )}

        <SectionLabel>Power</SectionLabel>
        <Row gap={spacing.md}>
          <Button title="Reboot" icon="refresh" variant="secondary" style={{ flex: 1 }} loading={busy === 'reboot'} onPress={() => power('reboot')} />
          <Button title="Shut down" icon="power" variant="danger" style={{ flex: 1 }} loading={busy === 'shutdown'} onPress={() => power('shutdown')} />
        </Row>
        {alerts.data && !alerts.data.installed && !alerts.data.config && (
          <Pressable onPress={() => router.push(`/device/${id}/alerts`)} style={{ marginTop: spacing.xl }}>
            <Card flat>
              <Row gap={14}>
                <Ionicons name="notifications-outline" size={26} color={t.text} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: t.text, fontSize: 16, fontWeight: '600' }}>Get alerts from this Pi</Text>
                  <Muted style={{ marginTop: 2 }}>High temperature, CPU, memory or disk — even when your phone is off.</Muted>
                </View>
                <Ionicons name="chevron-forward" size={18} color={t.text} />
              </Row>
            </Card>
          </Pressable>
        )}
        {device.demo && (
          <View style={{ marginTop: spacing.lg, alignItems: 'center' }}>
            <Badge label="SIMULATED DEVICE" color={t.info} />
          </View>
        )}
      </Screen>
    </>
  );
}

function Pill({ icon, label, iconColor }: { icon: IconName; label: string; iconColor?: string }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.pill, borderWidth: 1, borderColor: t.border }}>
      <Ionicons name={icon} size={icon === 'ellipse' ? 9 : 14} color={iconColor ?? t.text} />
      <Text style={{ color: t.text, fontSize: 13, fontWeight: '500' }}>{label}</Text>
    </View>
  );
}
