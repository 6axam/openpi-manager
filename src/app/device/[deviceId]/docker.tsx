import { router, Stack } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { View } from 'react-native';

import { Text } from '../../../components/Text';

import { Bar } from '../../../components/charts';
import { actionSheet, confirm, prompt, SheetAction } from '../../../components/dialogs';
import { Badge, Body, Button, Card, EmptyState, ErrorBanner, IconButton, KeyValue, Loading, Muted, Row, Screen, SectionLabel, Segmented, StatusDot } from '../../../components/ui';
import { useAction, useCurrentDevice, useRemote, withConnection } from '../../../lib/hooks';
import {
  bulkAction,
  composeUpdateCommand,
  Container,
  containerAction,
  ContainerAction,
  containerStats,
  ContainerStats,
  dockerDiskUsage,
  dockerNeedsSudo,
  groupStacks,
  listContainers,
  listImages,
  pruneImages,
  removeImage,
  Stack as DockerStack,
} from '../../../lib/pi/docker';
import { formatBytes, q } from '../../../lib/shell';
import { useAppStore } from '../../../lib/store/appStore';
import { startTask } from '../../../lib/tasks';
import { spacing, type, useTheme } from '../../../theme';

function healthColor(h: Container['health'], t: ReturnType<typeof useTheme>) {
  return h === 'healthy' ? t.success : h === 'unhealthy' ? t.danger : t.warning;
}

export default function DockerScreen() {
  const t = useTheme();
  const { id, device } = useCurrentDevice();
  const pollMs = useAppStore((s) => Math.max(5000, s.settings.pollIntervalMs * 2));
  const [tab, setTab] = useState<'containers' | 'images'>('containers');
  const [grouped, setGrouped] = useState(true);
  const containers = useRemote(listContainers, [], { intervalMs: pollMs });
  const anyRunning = !!containers.data?.some((c) => c.state === 'running');
  const stats = useRemote(containerStats, [], { intervalMs: pollMs, enabled: tab === 'containers' && anyRunning });
  const images = useRemote(listImages, [], { enabled: tab === 'images' });
  const df = useRemote(dockerDiskUsage, [], { enabled: tab === 'images' });
  const { busy, run } = useAction();

  const needsSudo = async () => (device ? withConnection(device, async (c) => dockerNeedsSudo(c)) : false);

  const act = async (c: Container, action: ContainerAction) => {
    if (action === 'rm' && !(await confirm({ title: `Remove ${c.name}?`, message: 'The container is deleted (volumes are kept).', destructive: true, confirmText: 'Remove' }))) return;
    await run(`${c.id}:${action}`, (conn) => containerAction(conn, c.id, action), `${c.name}: ${action === 'rm' ? 'removed' : action + ' ok'}`);
    containers.refresh();
  };

  const openMonitor = (c: Container) => router.push({ pathname: '/device/[deviceId]/container', params: { deviceId: id, id: c.id, name: c.name } });

  const menu = (c: Container) => {
    const running = c.state === 'running';
    const actions: SheetAction[] = [
      { label: 'Monitor', icon: 'pulse-outline', onPress: () => openMonitor(c) },
      ...(running
        ? [
            { label: 'Restart', icon: 'refresh' as const, onPress: () => act(c, 'restart') },
            { label: 'Stop', icon: 'stop-circle-outline' as const, onPress: () => act(c, 'stop') },
            { label: 'Pause', icon: 'pause-circle-outline' as const, onPress: () => act(c, 'pause') },
            {
              label: 'Shell into container',
              icon: 'terminal-outline' as const,
              onPress: async () => {
                const sudo = await needsSudo();
                const cmd = `${sudo ? 'sudo ' : ''}docker exec -it ${q(c.name)} sh -c 'command -v bash >/dev/null && exec bash || exec sh'`;
                router.push({ pathname: '/device/[deviceId]/terminal', params: { deviceId: id, cmd } });
              },
            },
          ]
        : c.state === 'paused'
          ? [{ label: 'Unpause', icon: 'play-circle-outline' as const, onPress: () => act(c, 'unpause') }]
          : [{ label: 'Start', icon: 'play-circle-outline' as const, onPress: () => act(c, 'start') }]),
      { label: 'Remove', icon: 'trash-outline', destructive: true, onPress: () => act(c, 'rm') },
    ];
    actionSheet(actions, c.name);
  };

  const stackMenu = (s: DockerStack) => {
    const ids = (filter: (c: Container) => boolean) => s.containers.filter(filter).map((c) => c.id);
    const bulk = async (action: 'start' | 'stop' | 'restart', list: string[]) => {
      if (action === 'stop' && !(await confirm({ title: `Stop stack ${s.name}?`, destructive: true, confirmText: 'Stop all' }))) return;
      await run(`stack:${s.name}`, (c) => bulkAction(c, list, action), `${s.name}: ${action} ok`);
      containers.refresh();
    };
    const actions: SheetAction[] = [
      { label: 'Restart all', icon: 'refresh', onPress: () => bulk('restart', ids((c) => c.state === 'running')) },
      { label: 'Start all', icon: 'play-circle-outline', onPress: () => bulk('start', ids((c) => c.state !== 'running')) },
      { label: 'Stop all', icon: 'stop-circle-outline', onPress: () => bulk('stop', ids((c) => c.state === 'running')) },
    ];
    if (s.dir)
      actions.push({
        label: 'Update stack (pull & recreate)',
        icon: 'cloud-download-outline',
        onPress: async () => {
          if (!(await confirm({ title: `Update ${s.name}?`, message: `Runs "docker compose pull && up -d" in ${s.dir}`, confirmText: 'Update' }))) return;
          startTask(id, { title: `Update ${s.name}`, command: composeUpdateCommand(s.dir!), sudo: await needsSudo(), successHint: 'Stack updated. Pull down on Docker to refresh.' });
        },
      });
    actionSheet(actions, `Stack ${s.name}${s.dir ? ` · ${s.dir}` : ''}`);
  };

  const pull = async () => {
    const image = await prompt({ title: 'Pull image', placeholder: 'e.g. nginx:latest' });
    if (image?.trim()) startTask(id, { title: `Pull ${image}`, command: `docker pull ${q(image.trim())}`, sudo: await needsSudo() });
  };

  const list = containers.data ?? [];
  const running = list.filter((c) => c.state === 'running');
  const unhealthy = list.filter((c) => c.health === 'unhealthy');
  const statList = Object.values(stats.data ?? {});
  const totalCpu = statList.reduce((a, s) => a + s.cpuPct, 0);
  const totalMem = statList.reduce((a, s) => a + s.memBytes, 0);
  const topCpu = [...statList].sort((a, b) => b.cpuPct - a.cpuPct)[0];
  const stacks = useMemo(() => groupStacks(list), [list]);
  const hasStacks = stacks.some((s) => s.name);

  const renderContainer = (c: Container) => {
    const s: ContainerStats | undefined = stats.data?.[c.name];
    const color = c.state === 'running' ? t.success : c.state === 'paused' || c.state === 'restarting' ? t.warning : t.textFaint;
    const isBusy = busy?.startsWith(`${c.id}:`);
    return (
      <Card key={c.id} style={{ marginBottom: spacing.sm }} onPress={() => openMonitor(c)} onLongPress={() => menu(c)}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Row style={{ flex: 1 }}>
            <StatusDot color={color} size={10} />
            <Body style={{ fontWeight: '600', flexShrink: 1 }} numberOfLines={1}>
              {c.name}
            </Body>
            {c.health && <Badge label={c.health.toUpperCase()} color={healthColor(c.health, t)} />}
          </Row>
          <IconButton icon="ellipsis-horizontal" color={t.textMuted} disabled={isBusy} onPress={() => menu(c)} accessibilityLabel="Container actions" />
        </Row>
        <Muted numberOfLines={1} style={{ marginTop: 2 }}>
          {c.image}
        </Muted>
        <Muted style={{ marginTop: 2, fontSize: 12 }}>{isBusy ? 'Working…' : c.status}</Muted>
        {s && (
          <View style={{ marginTop: 10, gap: 6 }}>
            <Row>
              <Muted style={{ width: 36, fontSize: 11, fontFamily: t.mono }}>CPU</Muted>
              <View style={{ flex: 1 }}>
                <Bar value={s.cpuPct} />
              </View>
              <Text style={{ width: 64, textAlign: 'right', color: t.text, fontSize: 12, fontVariant: ['tabular-nums'] }}>{s.cpu}</Text>
            </Row>
            <Row>
              <Muted style={{ width: 36, fontSize: 11, fontFamily: t.mono }}>MEM</Muted>
              <View style={{ flex: 1 }}>
                <Bar value={s.memPct} color={t.textMuted} />
              </View>
              <Text style={{ width: 64, textAlign: 'right', color: t.text, fontSize: 12, fontVariant: ['tabular-nums'] }}>{formatBytes(s.memBytes, 0)}</Text>
            </Row>
          </View>
        )}
        {!!c.ports && (
          <Muted numberOfLines={2} style={{ marginTop: 6, fontSize: 11, fontFamily: t.mono }}>
            {c.ports}
          </Muted>
        )}
      </Card>
    );
  };

  return (
    <Screen title="Docker" titleMuted="containers" refreshing={containers.refreshing || images.refreshing} onRefresh={() => (tab === 'containers' ? (containers.refresh(), stats.refresh()) : (images.refresh(), df.refresh()))}>
      <Stack.Screen options={{ title: '', headerRight: () => <IconButton filled icon="cloud-download-outline" onPress={pull} accessibilityLabel="Pull image" /> }} />
      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { value: 'containers', label: containers.data ? `Containers (${running.length}/${list.length})` : 'Containers' },
          { value: 'images', label: 'Images & disk' },
        ]}
      />
      <View style={{ height: spacing.md }} />

      {tab === 'containers' && (
        <>
          <ErrorBanner error={containers.error} onRetry={containers.refresh} />
          {containers.loading && !containers.data ? (
            <Loading label="Loading containers…" />
          ) : list.length === 0 && !containers.error ? (
            <EmptyState icon="cube-outline" title="No containers" message="Pull an image or start a compose project on the Pi." />
          ) : (
            <>
              <Card style={{ marginBottom: spacing.md }}>
                <Row style={{ justifyContent: 'space-around' }}>
                  <Summary label="Running" value={`${running.length}/${list.length}`} />
                  <Summary label="CPU" value={stats.data ? `${totalCpu.toFixed(1)}%` : '…'} />
                  <Summary label="Memory" value={stats.data ? formatBytes(totalMem, 0) : '…'} />
                  <Summary label="Unhealthy" value={String(unhealthy.length)} color={unhealthy.length ? t.danger : undefined} />
                </Row>
                {topCpu && topCpu.cpuPct > 0 && (
                  <Muted style={{ marginTop: 10, fontSize: 12, textAlign: 'center' }}>
                    Busiest: {topCpu.name} ({topCpu.cpu}) · refreshed every {pollMs / 1000}s
                  </Muted>
                )}
              </Card>
              {hasStacks && (
                <Row style={{ justifyContent: 'flex-end', marginBottom: spacing.sm }}>
                  <Button small variant="ghost" icon={grouped ? 'layers' : 'list'} title={grouped ? 'Grouped by stack' : 'Flat list'} onPress={() => setGrouped((g) => !g)} />
                </Row>
              )}
              {grouped && hasStacks
                ? stacks.map((s) => (
                    <View key={s.name || '_standalone'} style={{ marginBottom: spacing.sm }}>
                      <SectionLabel
                        right={
                          s.name ? (
                            <Row gap={6}>
                              {busy === `stack:${s.name}` && <Muted>…</Muted>}
                              <Muted>
                                {s.containers.filter((c) => c.state === 'running').length}/{s.containers.length} up
                              </Muted>
                              <IconButton icon="ellipsis-horizontal" size={18} color={t.textMuted} onPress={() => stackMenu(s)} accessibilityLabel={`Stack ${s.name} actions`} />
                            </Row>
                          ) : undefined
                        }
                      >
                        {s.name ? `▦ ${s.name}` : 'Standalone'}
                      </SectionLabel>
                      {s.containers.map(renderContainer)}
                    </View>
                  ))
                : list.map(renderContainer)}
            </>
          )}
        </>
      )}

      {tab === 'images' && (
        <>
          {df.data && (
            <Card style={{ marginBottom: spacing.md }}>
              <Text style={{ ...type.silk, fontFamily: t.mono, color: t.textMuted, textTransform: 'uppercase', marginBottom: 6 }}>Disk usage</Text>
              {df.data.map((r) => (
                <KeyValue key={r.type} label={`${r.type} (${r.active}/${r.total} active)`} value={`${r.size} · reclaim ${r.reclaimable}`} />
              ))}
            </Card>
          )}
          <ErrorBanner error={images.error ?? df.error} onRetry={images.refresh} />
          <Row style={{ marginBottom: spacing.md }}>
            <Button small variant="secondary" icon="cloud-download-outline" title="Pull image" onPress={pull} />
            <Button
              small
              variant="secondary"
              icon="sparkles-outline"
              title="Prune unused"
              loading={busy === 'prune'}
              onPress={async () => {
                if (await confirm({ title: 'Remove unused images?', message: 'Deletes every image not used by a container.', destructive: true, confirmText: 'Prune' })) {
                  await run('prune', pruneImages, 'Pruned unused images');
                  images.refresh();
                  df.refresh();
                }
              }}
            />
          </Row>
          {images.loading && !images.data ? (
            <Loading />
          ) : (
            (images.data ?? []).map((img) => (
              <Card key={img.id + img.tag} style={{ marginBottom: spacing.sm, paddingVertical: spacing.md }}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <View style={{ flex: 1 }}>
                    <Body numberOfLines={1} style={{ fontWeight: '500' }}>
                      {img.repository}
                    </Body>
                    <Muted style={{ fontSize: 12 }}>
                      {img.tag} · {img.size} · {img.createdSince}
                    </Muted>
                  </View>
                  <IconButton
                    icon="trash-outline"
                    color={t.danger}
                    onPress={async () => {
                      if (await confirm({ title: `Remove ${img.repository}:${img.tag}?`, destructive: true, confirmText: 'Remove' })) {
                        await run(`rmi:${img.id}`, (c) => removeImage(c, img.tag !== '<none>' ? `${img.repository}:${img.tag}` : img.id), 'Image removed');
                        images.refresh();
                      }
                    }}
                    accessibilityLabel="Remove image"
                  />
                </Row>
              </Card>
            ))
          )}
        </>
      )}
    </Screen>
  );
}

function Summary({ label, value, color }: { label: string; value: string; color?: string }) {
  const t = useTheme();
  return (
    <View style={{ alignItems: 'center' }}>
      <Text style={{ color: color ?? t.text, fontWeight: '700', fontSize: 16, fontVariant: ['tabular-nums'] }}>{value}</Text>
      <Text style={{ color: t.textMuted, fontSize: 11, fontFamily: t.mono, textTransform: 'uppercase', marginTop: 2 }}>{label}</Text>
    </View>
  );
}
