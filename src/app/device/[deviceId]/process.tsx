import { router, Stack, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { MetricChart, pushHistory } from '../../../components/charts';
import { actionSheet, confirm, prompt } from '../../../components/dialogs';
import { Badge, Body, Button, Card, ErrorBanner, IconButton, InfoBanner, KeyValue, ListCard, ListItem, Loading, Mono, Muted, Row, Screen, SectionLabel } from '../../../components/ui';
import { useAction, useCurrentDevice, useRemote } from '../../../lib/hooks';
import { detailCpu, getProcDetail, killProcess, ProcDetail, reniceProcess, STATE_LABELS } from '../../../lib/pi/processes';
import { formatBytes } from '../../../lib/shell';
import { useAppStore } from '../../../lib/store/appStore';
import { spacing, useTheme } from '../../../theme';

export default function ProcessDetailScreen() {
  const t = useTheme();
  const { id, device } = useCurrentDevice();
  const pid = Number(useLocalSearchParams<{ pid: string }>().pid);
  const pollMs = useAppStore((s) => Math.max(2000, s.settings.pollIntervalMs));
  const [sudo, setSudo] = useState(false);
  const [gone, setGone] = useState(false);
  const detail = useRemote((c) => getProcDetail(c, pid, sudo), [pid, sudo], { intervalMs: gone ? undefined : pollMs });
  const prev = useRef<ProcDetail | undefined>(undefined);
  const [cpuHist, setCpuHist] = useState<number[]>([]);
  const [memHist, setMemHist] = useState<number[]>([]);
  const [cpu, setCpu] = useState<number | null>(null);
  const { busy, run } = useAction();

  useEffect(() => {
    const d = detail.data;
    if (!d) return;
    const c = detailCpu(prev.current, d);
    if (c !== null) {
      setCpu(c);
      setCpuHist((h) => pushHistory(h, c));
    }
    setMemHist((h) => pushHistory(h, d.rssKb));
    prev.current = d;
  }, [detail.data]);

  useEffect(() => {
    const msg = detail.error instanceof Error ? detail.error.message : '';
    if (/no longer exists/.test(msg)) setGone(true);
  }, [detail.error]);

  const d = detail.data;
  const needsSudo = d && !sudo && d.user !== device?.username;
  const missingInfo = d && (!d.exe || d.openFiles === null);

  const signal = async (sig: 'TERM' | 'KILL' | 'HUP' | 'STOP' | 'CONT') => {
    if (sig === 'TERM' || sig === 'KILL') {
      const ok = await confirm({ title: `${sig === 'KILL' ? 'Force kill' : 'Stop'} ${d?.comm} (${pid})?`, message: d?.cmdline, destructive: true, confirmText: sig === 'KILL' ? 'Force kill' : 'Stop' });
      if (!ok) return;
    }
    await run(sig, (c) => killProcess(c, pid, sig, !!needsSudo || sudo), `Sent SIG${sig}`);
    detail.refresh();
  };

  const renice = async () => {
    const v = await prompt({ title: 'Change priority (nice)', message: '-20 = highest priority, 19 = lowest. Raising priority needs sudo.', defaultValue: String(d?.nice ?? 0), keyboardType: 'numeric' });
    if (v === null || v.trim() === '') return;
    const n = Number(v);
    await run('renice', (c) => reniceProcess(c, pid, n, n < (d?.nice ?? 0) || !!needsSudo), `Nice set to ${n}`);
    detail.refresh();
  };

  return (
    <Screen refreshing={detail.refreshing} onRefresh={detail.refresh}>
      <Stack.Screen
        options={{
          title: d ? `${d.comm} · ${pid}` : `PID ${pid}`,
          headerRight: () =>
            gone ? null : (
              <IconButton filled
                icon="ellipsis-vertical"
                onPress={() =>
                  actionSheet(
                    [
                      { label: 'Stop (SIGTERM)', icon: 'stop-circle-outline', onPress: () => signal('TERM') },
                      { label: 'Reload (SIGHUP)', icon: 'reload', onPress: () => signal('HUP') },
                      d?.state === 'T'
                        ? { label: 'Resume (SIGCONT)', icon: 'play-outline', onPress: () => signal('CONT') }
                        : { label: 'Pause (SIGSTOP)', icon: 'pause-outline', onPress: () => signal('STOP') },
                      { label: 'Change priority', icon: 'speedometer-outline', onPress: renice },
                      { label: 'Force kill (SIGKILL)', icon: 'skull-outline', destructive: true, onPress: () => signal('KILL') },
                    ],
                    `${d?.comm ?? ''} · PID ${pid}`
                  )
                }
                accessibilityLabel="Process actions"
              />
            ),
        }}
      />
      {gone && <InfoBanner color={t.warning} icon="exit-outline">This process has exited.</InfoBanner>}
      {!gone && <ErrorBanner error={detail.error} onRetry={detail.refresh} />}
      {!d ? (
        detail.loading ? <Loading /> : null
      ) : (
        <>
          <Card>
            <Row style={{ justifyContent: 'space-between' }}>
              <Body style={{ fontWeight: '700', fontSize: 17, flex: 1 }} numberOfLines={1}>
                {d.comm}
              </Body>
              <Badge label={(STATE_LABELS[d.state] ?? d.state).toUpperCase()} color={d.state === 'R' ? t.success : d.state === 'Z' || d.state === 'T' ? t.warning : t.textMuted} />
            </Row>
            <Mono style={{ marginTop: 8, color: t.textMuted }} numberOfLines={4}>
              {d.cmdline || `[${d.comm}]`}
            </Mono>
          </Card>

          {d.owner && d.owner.kind !== 'other' && (
            <View style={{ marginTop: spacing.md }}>
              <ListCard>
                {d.owner.kind === 'service' && (
                  <ListItem
                    icon="cog"
                    iconColor={t.textMuted}
                    title={`Service: ${d.owner.unit.replace(/\.service$/, '')}`}
                    subtitle="Managed by systemd — open to restart or view logs"
                    chevron
                    onPress={() => d.owner?.kind === 'service' && router.push({ pathname: '/device/[deviceId]/service', params: { deviceId: id, unit: d.owner.unit } })}
                  />
                )}
                {d.owner.kind === 'container' && (
                  <ListItem
                    icon="cube"
                    iconColor={t.textMuted}
                    title={`Docker container ${d.owner.id.slice(0, 12)}`}
                    subtitle="Runs inside a container — open the container monitor"
                    chevron
                    onPress={() => d.owner?.kind === 'container' && router.push({ pathname: '/device/[deviceId]/container', params: { deviceId: id, id: d.owner.id, name: d.owner.id.slice(0, 12) } })}
                  />
                )}
                {d.owner.kind === 'session' && <ListItem icon="person-outline" title="User session" subtitle={d.owner.name} />}
              </ListCard>
            </View>
          )}

          <SectionLabel right={<Muted>{gone ? 'stopped' : `every ${pollMs / 1000}s`}</Muted>}>Live usage</SectionLabel>
          <Card>
            <MetricChart label="CPU (100% = one core)" value={cpu === null ? '…' : `${cpu.toFixed(1)}%`} data={cpuHist} color={t.primary} min={0} max={Math.max(100, ...cpuHist)} />
            <MetricChart label="Memory (RSS)" value={formatBytes(d.rssKb * 1024)} data={memHist} color={t.textMuted} min={0} />
            {d.memTotalKb > 0 && <Muted style={{ fontSize: 12 }}>{((d.rssKb / d.memTotalKb) * 100).toFixed(1)}% of RAM · virtual {formatBytes(d.vmKb * 1024, 0)} · swap {formatBytes(d.swapKb * 1024, 0)}</Muted>}
          </Card>

          <SectionLabel>Details</SectionLabel>
          {(needsSudo || missingInfo) && !sudo && (
            <Button small variant="secondary" icon="shield-outline" title="Show full details (sudo)" onPress={() => setSudo(true)} style={{ alignSelf: 'flex-start', marginBottom: spacing.sm }} />
          )}
          <Card>
            <KeyValue label="User" value={d.user} />
            <KeyValue label="Parent PID" value={d.ppid} mono />
            <KeyValue label="Threads" value={d.threads} />
            <KeyValue label="Nice" value={d.nice} />
            <KeyValue label="Started" value={d.startedAt || '—'} />
            <KeyValue label="Executable" value={d.exe || '— (needs sudo)'} mono />
            <KeyValue label="Working dir" value={d.cwd || '—'} mono />
            <KeyValue label="Open files" value={d.openFiles ?? '— (needs sudo)'} />
            <KeyValue label="Context switches" value={`${d.ctxVoluntary.toLocaleString()} vol · ${d.ctxInvoluntary.toLocaleString()} invol`} />
          </Card>

          {d.ports.length > 0 && (
            <>
              <SectionLabel>Listening</SectionLabel>
              <Card>
                {d.ports.map((p) => (
                  <Mono key={p}>{p}</Mono>
                ))}
              </Card>
            </>
          )}

          <SectionLabel>Family</SectionLabel>
          <ListCard>
            {d.ppid > 0 && (
              <ListItem icon="arrow-up" title={`Parent · PID ${d.ppid}`} chevron onPress={() => router.push({ pathname: '/device/[deviceId]/process', params: { deviceId: id, pid: String(d.ppid) } })} />
            )}
            {d.children.map((c) => (
              <ListItem
                key={c.pid}
                icon="arrow-forward"
                iconColor={t.textMuted}
                title={`${c.comm} · PID ${c.pid}`}
                chevron
                onPress={() => router.push({ pathname: '/device/[deviceId]/process', params: { deviceId: id, pid: String(c.pid) } })}
              />
            ))}
            {d.children.length === 0 && d.ppid === 0 ? <ListItem title="No parent or children" /> : null}
          </ListCard>

          {!gone && (
            <Row style={{ marginTop: spacing.xl }}>
              <Button style={{ flex: 1 }} variant="secondary" icon="stop-circle-outline" title="Stop" loading={busy === 'TERM'} onPress={() => signal('TERM')} />
              <Button style={{ flex: 1 }} variant="danger" icon="skull-outline" title="Kill" loading={busy === 'KILL'} onPress={() => signal('KILL')} />
            </Row>
          )}
        </>
      )}
    </Screen>
  );
}
