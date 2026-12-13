import { Ionicons } from '@expo/vector-icons';
import { Href, router, Stack } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { Pressable, Text, useWindowDimensions, View } from 'react-native';

import { Bar, Gauge, levelColor, Sparkline } from '../../../components/charts';
import { confirm, toast, toastError } from '../../../components/dialogs';
import { Badge, Body, Button, Card, ErrorBanner, IconButton, IconName, InfoBanner, KeyValue, Loading, Muted, Row, Screen, SectionLabel } from '../../../components/ui';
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

const TOOLS: { key: string; label: string; icon: IconName; color: string }[] = [
  { key: 'terminal', label: 'Terminal', icon: 'terminal', color: '#3FB950' },
  { key: 'files', label: 'Files', icon: 'folder-open', color: '#2F81F7' },
  { key: 'services', label: 'Services', icon: 'cog', color: '#A371F7' },
  { key: 'docker', label: 'Docker', icon: 'cube', color: '#1D9BF0' },
  { key: 'processes', label: 'Processes', icon: 'pulse', color: '#F0883E' },
  { key: 'gpio', label: 'GPIO', icon: 'hardware-chip', color: '#C51A4A' },
  { key: 'packages', label: 'Updates', icon: 'cloud-download', color: '#39C5CF' },
  { key: 'network', label: 'Network', icon: 'wifi', color: '#D29922' },
  { key: 'logs', label: 'Logs', icon: 'document-text', color: '#8B949E' },
  { key: 'cron', label: 'Cron', icon: 'calendar', color: '#E3B341' },
  { key: 'alerts', label: 'Alerts', icon: 'notifications', color: '#F85149' },
  { key: 'commands', label: 'Commands', icon: 'flash', color: '#F778BA' },
  { key: 'config', label: 'Config', icon: 'options', color: '#56D364' },
];

function ToolGrid({ deviceId }: { deviceId: string }) {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const cols = width > 700 ? 6 : 4;
  const size = (Math.min(width, 900) - spacing.lg * 2 - spacing.sm * (cols - 1)) / cols;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
      {TOOLS.map((tool) => (
        <Pressable
          key={tool.key}
          onPress={() => router.push(`/device/${deviceId}/${tool.key}` as Href)}
          style={({ pressed }) => ({
            width: size,
            paddingVertical: 14,
            alignItems: 'center',
            borderRadius: radius.md,
            backgroundColor: pressed ? t.surfaceAlt : t.surface,
            borderWidth: 0.5,
            borderColor: t.border,
          })}
        >
          <View style={{ width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: tool.color + '22' }}>
            <Ionicons name={tool.icon} size={21} color={tool.color} />
          </View>
          <Text style={{ color: t.text, fontSize: 12, marginTop: 8, fontWeight: '500' }} numberOfLines={1}>
            {tool.label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

export default function Dashboard() {
  const t = useTheme();
  const { id, device, status, error: connError } = useCurrentDevice();
  const settings = useAppStore((s) => s.settings);
  const markSeen = useAppStore((s) => s.markSeen);
  const { width } = useWindowDimensions();
  const chartWidth = Math.min(width, 900) - spacing.lg * 4;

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
  const tempDisplay = (c: number | null) =>
    c === null ? '—' : settings.temperatureUnit === 'F' ? `${Math.round((c * 9) / 5 + 32)}°F` : `${c.toFixed(1)}°C`;
  const throttled = decodeThrottled(m?.throttled ?? null);
  const last = history[history.length - 1];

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

  return (
    <>
      <Stack.Screen
        options={{
          title: device.name,
          headerRight: () => (
            <Row gap={2}>
              <IconButton icon="terminal-outline" onPress={() => router.push(`/device/${id}/terminal`)} accessibilityLabel="Terminal" />
              <IconButton icon="create-outline" onPress={() => router.push({ pathname: '/device-form', params: { id } })} accessibilityLabel="Edit device" />
            </Row>
          ),
        }}
      />
      <Screen refreshing={info.refreshing || metrics.refreshing} onRefresh={refresh}>
        {loadError ? <ErrorBanner error={loadError ?? connError} onRetry={refresh} /> : null}
        {status === 'connecting' && !m && <Loading label={`Connecting to ${device.host}…`} />}

        {info.data && (
          <Card>
            <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <View style={{ flex: 1 }}>
                <Body style={{ fontWeight: '700', fontSize: 16 }}>{info.data.model}</Body>
                <Muted style={{ marginTop: 2 }}>{info.data.os}</Muted>
              </View>
              {m && <Badge label={`up ${formatDuration(m.uptimeSec)}`} color={t.success} />}
            </Row>
            <View style={{ marginTop: spacing.md }}>
              <KeyValue label="Hostname" value={info.data.hostname} />
              <KeyValue label="IP" value={m?.ips.slice(0, 2).join(', ') || device.host} mono />
              <KeyValue label="Kernel" value={`${info.data.kernel} (${info.data.arch})`} mono />
              {m && <KeyValue label="Load" value={m.load.map((x) => x.toFixed(2)).join('  ')} mono />}
            </View>
          </Card>
        )}

        {!!alerts.data?.firing.length && (
          <Pressable onPress={() => router.push(`/device/${id}/alerts`)} style={{ marginTop: spacing.md }}>
            <InfoBanner color={t.danger} icon="flame">
              {alerts.data.firing.length} active alert{alerts.data.firing.length === 1 ? '' : 's'}:{' '}
              {alerts.data.firing.map((f) => alerts.data?.config?.rules.find((r) => r.id === f.ruleId)?.name ?? f.ruleId).join(', ')} — tap to view
            </InfoBanner>
          </Pressable>
        )}
        {alerts.data && !alerts.data.installed && !alerts.data.config && (
          <Pressable onPress={() => router.push(`/device/${id}/alerts`)} style={{ marginTop: spacing.md }}>
            <InfoBanner icon="notifications-outline">Get notified about high temperature, CPU, memory or disk — set up alerts.</InfoBanner>
          </Pressable>
        )}
        {throttled.now.length > 0 && (
          <View style={{ marginTop: spacing.md }}>
            <InfoBanner color={t.danger} icon="flash">
              {throttled.now.join(', ')} right now — check your power supply and cooling.
            </InfoBanner>
          </View>
        )}
        {throttled.now.length === 0 && throttled.past.length > 0 && (
          <View style={{ marginTop: spacing.md }}>
            <InfoBanner color={t.warning} icon="warning">
              Since boot: {throttled.past.join(', ').toLowerCase()} occurred.
            </InfoBanner>
          </View>
        )}

        {m && (
          <>
            <SectionLabel right={<Muted>every {Math.round(settings.pollIntervalMs / 100) / 10}s</Muted>}>Live</SectionLabel>
            <Card>
              <Row style={{ justifyContent: 'space-around', flexWrap: 'wrap', rowGap: spacing.md }}>
                <Gauge value={current.cpu} label="CPU" display={`${Math.round(current.cpu)}%`} sub={m.cpuFreqMhz ? `${(m.cpuFreqMhz / 1000).toFixed(2)} GHz` : undefined} />
                <Gauge value={memPct} label="Memory" display={`${Math.round(memPct)}%`} sub={`${formatBytes((m.memTotalKb - m.memAvailableKb) * 1024)} / ${formatBytes(m.memTotalKb * 1024, 0)}`} />
                <Gauge
                  value={m.tempC ?? 0}
                  label="Temp"
                  display={tempDisplay(m.tempC)}
                  color={m.tempC === null ? t.textFaint : levelColor(m.tempC, t, 65, 80)}
                  sub={m.voltage ? `${m.voltage.toFixed(2)} V core` : undefined}
                />
                <Gauge value={diskPct} label="Disk /" display={`${Math.round(diskPct)}%`} sub={`${formatBytes((m.diskTotalKb - m.diskUsedKb) * 1024)} free`} />
              </Row>
            </Card>

            {history.length > 1 && (
              <Card style={{ marginTop: spacing.md }}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <Muted style={{ fontWeight: '600' }}>CPU</Muted>
                  <Muted>{Math.round(current.cpu)}%</Muted>
                </Row>
                <Sparkline data={history.map((h) => h.cpu)} width={chartWidth} max={100} color={t.primary} />
                {m.tempC !== null && (
                  <>
                    <Row style={{ justifyContent: 'space-between', marginTop: spacing.md }}>
                      <Muted style={{ fontWeight: '600' }}>Temperature</Muted>
                      <Muted>{tempDisplay(m.tempC)}</Muted>
                    </Row>
                    <Sparkline data={history.map((h) => h.temp)} width={chartWidth} min={30} max={85} color={t.warning} />
                  </>
                )}
                <Row style={{ justifyContent: 'space-between', marginTop: spacing.md }}>
                  <Muted style={{ fontWeight: '600' }}>Network</Muted>
                  <Muted>
                    ↓ {formatBytes(last?.rxRate ?? 0)}/s · ↑ {formatBytes(last?.txRate ?? 0)}/s
                  </Muted>
                </Row>
                <Sparkline data={history.map((h) => h.rxRate)} width={chartWidth} color={t.info} height={36} />
              </Card>
            )}

            {current.cores.length > 1 && (
              <Card style={{ marginTop: spacing.md }}>
                <Muted style={{ fontWeight: '600', marginBottom: 8 }}>Per core</Muted>
                {current.cores.map((c, i) => (
                  <Row key={i} style={{ marginVertical: 3 }}>
                    <Muted style={{ width: 44, fontSize: 12 }}>core {i}</Muted>
                    <View style={{ flex: 1 }}>
                      <Bar value={c} />
                    </View>
                    <Muted style={{ width: 40, textAlign: 'right', fontSize: 12 }}>{Math.round(c)}%</Muted>
                  </Row>
                ))}
                {m.swapTotalKb > 0 && (
                  <Row style={{ marginTop: 10 }}>
                    <Muted style={{ width: 44, fontSize: 12 }}>swap</Muted>
                    <View style={{ flex: 1 }}>
                      <Bar value={((m.swapTotalKb - m.swapFreeKb) / m.swapTotalKb) * 100} />
                    </View>
                    <Muted style={{ width: 40, textAlign: 'right', fontSize: 12 }}>{formatBytes((m.swapTotalKb - m.swapFreeKb) * 1024, 0)}</Muted>
                  </Row>
                )}
              </Card>
            )}
          </>
        )}

        <SectionLabel>Tools</SectionLabel>
        <ToolGrid deviceId={id} />

        <SectionLabel>Power</SectionLabel>
        <Row gap={spacing.md}>
          <Button title="Reboot" icon="refresh" variant="secondary" style={{ flex: 1 }} loading={busy === 'reboot'} onPress={() => power('reboot')} />
          <Button title="Shut down" icon="power" variant="danger" style={{ flex: 1 }} loading={busy === 'shutdown'} onPress={() => power('shutdown')} />
        </Row>
      </Screen>
    </>
  );
}
