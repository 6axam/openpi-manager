import { router, Stack, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Text } from '../../../components/Text';

import { Bar, MetricChart, pushHistory } from '../../../components/charts';
import { actionSheet, confirm } from '../../../components/dialogs';
import { Badge, Card, EmptyState, ErrorBanner, IconButton, KeyValue, Loading, Muted, OutputBox, Row, Screen, SearchBar, SectionLabel, Segmented } from '../../../components/ui';
import { useAction, useCurrentDevice, useRemote, withConnection } from '../../../lib/hooks';
import { containerAction, ContainerAction, containerLogs, containerStatsOne, ContainerStats, containerTop, dockerNeedsSudo, inspectContainer } from '../../../lib/pi/docker';
import { formatBytes, q } from '../../../lib/shell';
import { spacing, useTheme } from '../../../theme';

interface Inspect {
  Name?: string;
  Created?: string;
  RestartCount?: number;
  State?: { Status?: string; StartedAt?: string; Health?: { Status?: string; Log?: { Output?: string; ExitCode?: number }[] }; OOMKilled?: boolean; ExitCode?: number };
  Config?: { Image?: string; Env?: string[]; Cmd?: string[]; Entrypoint?: string[] | null };
  HostConfig?: { RestartPolicy?: { Name?: string }; Memory?: number; NanoCpus?: number };
  Mounts?: { Source: string; Destination: string; Type?: string }[];
  NetworkSettings?: { Networks?: Record<string, { IPAddress?: string }>; Ports?: Record<string, { HostIp: string; HostPort: string }[] | null> };
}

type Tab = 'monitor' | 'processes' | 'logs' | 'info';

export default function ContainerScreen() {
  const t = useTheme();
  const { id: deviceId, device } = useCurrentDevice();
  const params = useLocalSearchParams<{ id: string; name: string }>();
  const cid = String(params.id);
  const [tab, setTab] = useState<Tab>('monitor');
  const info = useRemote((c) => inspectContainer(c, cid) as Promise<Inspect | null>, [cid], { intervalMs: 15000 });
  const running = info.data?.State?.Status === 'running';
  const name = info.data?.Name?.replace(/^\//, '') || String(params.name ?? cid.slice(0, 12));
  const { busy, run } = useAction();

  const act = async (action: ContainerAction) => {
    if (action === 'rm' && !(await confirm({ title: `Remove ${name}?`, destructive: true, confirmText: 'Remove' }))) return;
    await run(action, (c) => containerAction(c, cid, action), `${name}: ${action} ok`);
    if (action === 'rm') router.back();
    else info.refresh();
  };

  const shell = async () => {
    const sudo = device ? await withConnection(device, async (c) => dockerNeedsSudo(c)) : false;
    const cmd = `${sudo ? 'sudo ' : ''}docker exec -it ${q(name)} sh -c 'command -v bash >/dev/null && exec bash || exec sh'`;
    router.push({ pathname: '/device/[deviceId]/terminal', params: { deviceId, cmd } });
  };

  return (
    <Screen refreshing={info.refreshing} onRefresh={info.refresh}>
      <Stack.Screen
        options={{
          title: name,
          headerRight: () => (
            <IconButton filled
              icon="ellipsis-vertical"
              onPress={() =>
                actionSheet(
                  [
                    ...(running
                      ? [
                          { label: 'Restart', icon: 'refresh' as const, onPress: () => act('restart') },
                          { label: 'Stop', icon: 'stop-circle-outline' as const, onPress: () => act('stop') },
                          { label: 'Pause', icon: 'pause-circle-outline' as const, onPress: () => act('pause') },
                          { label: 'Open shell', icon: 'terminal-outline' as const, onPress: shell },
                        ]
                      : info.data?.State?.Status === 'paused'
                        ? [{ label: 'Unpause', icon: 'play-circle-outline' as const, onPress: () => act('unpause') }]
                        : [{ label: 'Start', icon: 'play-circle-outline' as const, onPress: () => act('start') }]),
                    { label: 'Remove', icon: 'trash-outline', destructive: true, onPress: () => act('rm') },
                  ],
                  name
                )
              }
              accessibilityLabel="Container actions"
            />
          ),
        }}
      />
      <Row style={{ marginBottom: spacing.md, flexWrap: 'wrap' }}>
        <Badge label={(info.data?.State?.Status ?? '…').toUpperCase()} color={running ? t.success : t.textMuted} />
        {info.data?.State?.Health?.Status && (
          <Badge label={info.data.State.Health.Status.toUpperCase()} color={info.data.State.Health.Status === 'healthy' ? t.success : info.data.State.Health.Status === 'unhealthy' ? t.danger : t.warning} />
        )}
        {!!info.data?.RestartCount && <Badge label={`${info.data.RestartCount} RESTARTS`} color={t.warning} />}
        {info.data?.State?.OOMKilled && <Badge label="OOM KILLED" color={t.danger} />}
        {busy && <Muted>{busy}…</Muted>}
      </Row>
      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { value: 'monitor', label: 'Monitor' },
          { value: 'processes', label: 'Processes' },
          { value: 'logs', label: 'Logs' },
          { value: 'info', label: 'Info' },
        ]}
      />
      <View style={{ height: spacing.md }} />
      {tab === 'monitor' && <MonitorTab cid={cid} running={running} memLimit={info.data?.HostConfig?.Memory} />}
      {tab === 'processes' && <ProcessesTab cid={cid} running={running} deviceId={deviceId} />}
      {tab === 'logs' && <LogsTab cid={cid} />}
      {tab === 'info' && <InfoTab info={info.data} error={info.error} />}
    </Screen>
  );
}

function MonitorTab({ cid, running, memLimit }: { cid: string; running: boolean; memLimit?: number }) {
  const t = useTheme();
  const stats = useRemote((c) => containerStatsOne(c, cid), [cid], { intervalMs: running ? 3000 : undefined, enabled: running });
  const prev = useRef<{ s: ContainerStats; ts: number } | undefined>(undefined);
  const [hist, setHist] = useState({ cpu: [] as number[], mem: [] as number[], rx: [] as number[], tx: [] as number[] });
  const [rates, setRates] = useState({ rx: 0, tx: 0, read: 0, write: 0 });

  useEffect(() => {
    const s = stats.data;
    if (!s) return;
    const now = Date.now();
    const p = prev.current;
    const dt = p ? (now - p.ts) / 1000 : 0;
    const rate = (a: number, b: number) => (p && dt > 0 ? Math.max(0, (a - b) / dt) : 0);
    const r = p
      ? { rx: rate(s.netRx, p.s.netRx), tx: rate(s.netTx, p.s.netTx), read: rate(s.blockRead, p.s.blockRead), write: rate(s.blockWrite, p.s.blockWrite) }
      : { rx: 0, tx: 0, read: 0, write: 0 };
    setRates(r);
    setHist((h) => ({ cpu: pushHistory(h.cpu, s.cpuPct), mem: pushHistory(h.mem, s.memBytes), rx: pushHistory(h.rx, r.rx), tx: pushHistory(h.tx, r.tx) }));
    prev.current = { s, ts: now };
  }, [stats.data]);

  if (!running) return <EmptyState icon="pause-circle-outline" title="Container is not running" message="Start it to see live resource usage." />;
  const s = stats.data;
  return (
    <>
      <ErrorBanner error={stats.error} onRetry={stats.refresh} />
      {!s ? (
        <Loading label="Sampling docker stats…" />
      ) : (
        <>
          <Card>
            <MetricChart label="CPU (100% = one core)" value={s.cpu} data={hist.cpu} color={t.primary} min={0} max={Math.max(100, ...hist.cpu)} />
            <MetricChart label="Memory" value={`${formatBytes(s.memBytes)} · ${s.memPerc}`} data={hist.mem} color={t.textMuted} min={0} />
            {s.memLimitBytes > 0 && (
              <View style={{ marginBottom: 12 }}>
                <Bar value={(s.memBytes / s.memLimitBytes) * 100} />
                <Muted style={{ fontSize: 11, marginTop: 4 }}>
                  of {formatBytes(s.memLimitBytes)} {memLimit ? 'container limit' : '(no limit set — host RAM)'}
                </Muted>
              </View>
            )}
            <MetricChart label="Network ↓" value={`${formatBytes(rates.rx)}/s`} data={hist.rx} color={t.ink} min={0} height={32} />
            <MetricChart label="Network ↑" value={`${formatBytes(rates.tx)}/s`} data={hist.tx} color={t.textMuted} min={0} height={32} />
          </Card>
          <SectionLabel>Totals</SectionLabel>
          <Card>
            <KeyValue label="Network I/O" value={s.net} mono />
            <KeyValue label="Block I/O" value={`${formatBytes(s.blockRead)} read · ${formatBytes(s.blockWrite)} written`} />
            <KeyValue label="Disk rate" value={`${formatBytes(rates.read)}/s read · ${formatBytes(rates.write)}/s write`} />
            <KeyValue label="PIDs" value={s.pids} />
          </Card>
        </>
      )}
    </>
  );
}

function ProcessesTab({ cid, running, deviceId }: { cid: string; running: boolean; deviceId: string }) {
  const t = useTheme();
  const top = useRemote((c) => containerTop(c, cid), [cid], { intervalMs: running ? 5000 : undefined, enabled: running });
  if (!running) return <EmptyState icon="pause-circle-outline" title="Container is not running" />;
  return (
    <>
      <ErrorBanner error={top.error} onRetry={top.refresh} />
      {top.loading && !top.data ? (
        <Loading />
      ) : (
        <Card style={{ padding: 0 }}>
          {(top.data ?? []).map((p, i) => (
            <Pressable
              key={p.pid}
              onPress={() => router.push({ pathname: '/device/[deviceId]/process', params: { deviceId, pid: String(p.pid) } })}
              style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', padding: spacing.md, gap: 8 }, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.border }, pressed && { backgroundColor: t.surfaceAlt }]}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={{ color: t.text, fontFamily: t.mono, fontSize: 12 }}>
                  {p.args}
                </Text>
                <Text style={{ color: t.textFaint, fontSize: 11, marginTop: 2 }}>
                  host PID {p.pid} · {p.user} · up {p.elapsed}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={{ color: t.text, fontWeight: '600', fontVariant: ['tabular-nums'] }}>{p.cpu.toFixed(1)}%</Text>
                <Text style={{ color: t.textMuted, fontSize: 12 }}>{formatBytes(p.rssKb * 1024, 0)}</Text>
              </View>
            </Pressable>
          ))}
        </Card>
      )}
      <Muted style={{ marginTop: spacing.sm, fontSize: 11 }}>From `docker top` (CPU here is lifetime average). Tap a process for live usage.</Muted>
    </>
  );
}

function LogsTab({ cid }: { cid: string }) {
  const [tail, setTail] = useState<'100' | '300' | '1000'>('300');
  const [filter, setFilter] = useState('');
  const logs = useRemote((c) => containerLogs(c, cid, Number(tail)), [cid, tail], { intervalMs: 8000 });
  const text = useMemo(() => {
    if (!filter) return logs.data ?? '';
    const f = filter.toLowerCase();
    return (logs.data ?? '')
      .split('\n')
      .filter((l) => l.toLowerCase().includes(f))
      .join('\n');
  }, [logs.data, filter]);
  return (
    <>
      <Segmented
        value={tail}
        onChange={setTail}
        options={[
          { value: '100', label: 'Last 100' },
          { value: '300', label: 'Last 300' },
          { value: '1000', label: 'Last 1000' },
        ]}
      />
      <View style={{ height: spacing.sm }} />
      <SearchBar value={filter} onChangeText={setFilter} placeholder="Filter (e.g. error)" />
      <ErrorBanner error={logs.error} onRetry={logs.refresh} />
      {logs.loading && !logs.data ? <Loading /> : <OutputBox text={text} maxHeight={600} style={{ marginTop: 12 }} />}
    </>
  );
}

function InfoTab({ info, error }: { info: Inspect | null | undefined; error: unknown }) {
  const t = useTheme();
  if (error) return <ErrorBanner error={error} />;
  if (!info) return <Loading />;
  const ports = Object.entries(info.NetworkSettings?.Ports ?? {}).flatMap(([cport, binds]) => (binds ?? []).map((b) => `${b.HostIp || '0.0.0.0'}:${b.HostPort} → ${cport}`));
  const health = info.State?.Health?.Log?.slice(-1)[0];
  return (
    <>
      <Card>
        <KeyValue label="Image" value={info.Config?.Image} mono />
        <KeyValue label="Started" value={info.State?.StartedAt ? new Date(info.State.StartedAt).toLocaleString() : '—'} />
        <KeyValue label="Created" value={info.Created ? new Date(info.Created).toLocaleString() : '—'} />
        <KeyValue label="Restart policy" value={info.HostConfig?.RestartPolicy?.Name || 'no'} />
        <KeyValue label="Memory limit" value={info.HostConfig?.Memory ? formatBytes(info.HostConfig.Memory) : 'none'} />
        <KeyValue label="CPU limit" value={info.HostConfig?.NanoCpus ? `${info.HostConfig.NanoCpus / 1e9} cores` : 'none'} />
        <KeyValue label="Command" value={[...(info.Config?.Entrypoint ?? []), ...(info.Config?.Cmd ?? [])].join(' ') || '—'} mono />
      </Card>
      {health && (
        <>
          <SectionLabel>Last health check</SectionLabel>
          <OutputBox text={`exit ${health.ExitCode}\n${health.Output ?? ''}`} maxHeight={200} />
        </>
      )}
      {ports.length > 0 && (
        <>
          <SectionLabel>Ports</SectionLabel>
          <Card>{ports.map((p) => <KeyValue key={p} label="" value={p} mono />)}</Card>
        </>
      )}
      <SectionLabel>Networks</SectionLabel>
      <Card>
        {Object.entries(info.NetworkSettings?.Networks ?? {}).map(([n, v]) => (
          <KeyValue key={n} label={n} value={v.IPAddress || '—'} mono />
        ))}
      </Card>
      {(info.Mounts ?? []).length > 0 && (
        <>
          <SectionLabel>Mounts</SectionLabel>
          <Card>
            {(info.Mounts ?? []).map((m) => (
              <KeyValue key={m.Destination} label={m.Type ?? 'mount'} value={`${m.Source} → ${m.Destination}`} mono />
            ))}
          </Card>
        </>
      )}
      <SectionLabel>Environment ({info.Config?.Env?.length ?? 0})</SectionLabel>
      <OutputBox text={(info.Config?.Env ?? []).map((e) => e.replace(/=(.*)$/, (_m, v: string) => (/(pass|secret|token|key)/i.test(e.split('=')[0]) ? '=••••••' : `=${v}`))).join('\n')} maxHeight={260} />
      <Muted style={{ fontSize: 11, marginTop: 6, color: t.textFaint }}>Values of variables that look like secrets are hidden.</Muted>
    </>
  );
}
