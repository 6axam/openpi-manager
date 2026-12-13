import { router, Stack } from 'expo-router';
import React, { useState } from 'react';
import { View } from 'react-native';

import { actionSheet, confirm, prompt, SheetAction } from '../../../components/dialogs';
import { Badge, Body, Button, Card, EmptyState, ErrorBanner, IconButton, Loading, Muted, Row, Screen, Segmented, StatusDot } from '../../../components/ui';
import { useAction, useCurrentDevice, useRemote, withConnection } from '../../../lib/hooks';
import { Container, containerAction, ContainerAction, containerStats, dockerNeedsSudo, listContainers, listImages, pruneImages, removeImage } from '../../../lib/pi/docker';
import { q } from '../../../lib/shell';
import { startTask } from '../../../lib/tasks';
import { spacing, useTheme } from '../../../theme';

export default function DockerScreen() {
  const t = useTheme();
  const { id, device } = useCurrentDevice();
  const [tab, setTab] = useState<'containers' | 'images'>('containers');
  const containers = useRemote(listContainers, [], { intervalMs: 10000 });
  const stats = useRemote(containerStats, [], { intervalMs: 10000, enabled: tab === 'containers' && !!containers.data?.some((c) => c.state === 'running') });
  const images = useRemote(listImages, [], { enabled: tab === 'images' });
  const { busy, run } = useAction();

  const act = async (c: Container, action: ContainerAction) => {
    if (action === 'rm' && !(await confirm({ title: `Remove ${c.name}?`, message: 'The container is deleted (volumes are kept).', destructive: true, confirmText: 'Remove' }))) return;
    await run(`${c.id}:${action}`, (conn) => containerAction(conn, c.id, action), `${c.name}: ${action === 'rm' ? 'removed' : action + ' ok'}`);
    containers.refresh();
  };

  const menu = (c: Container) => {
    const running = c.state === 'running';
    const actions: SheetAction[] = [
      { label: 'Logs', icon: 'document-text-outline', onPress: () => router.push({ pathname: '/device/[deviceId]/container', params: { deviceId: id, id: c.id, name: c.name } }) },
      ...(running
        ? [
            { label: 'Restart', icon: 'refresh' as const, onPress: () => act(c, 'restart') },
            { label: 'Stop', icon: 'stop-circle-outline' as const, onPress: () => act(c, 'stop') },
            { label: 'Pause', icon: 'pause-circle-outline' as const, onPress: () => act(c, 'pause') },
          ]
        : c.state === 'paused'
          ? [{ label: 'Unpause', icon: 'play-circle-outline' as const, onPress: () => act(c, 'unpause') }]
          : [{ label: 'Start', icon: 'play-circle-outline' as const, onPress: () => act(c, 'start') }]),
      ...(running
        ? [
            {
              label: 'Shell into container',
              icon: 'terminal-outline' as const,
              onPress: async () => {
                const sudo = device ? await withConnection(device, async (conn) => dockerNeedsSudo(conn)) : false;
                const cmd = `${sudo ? 'sudo ' : ''}docker exec -it ${q(c.name)} sh -c 'command -v bash >/dev/null && exec bash || exec sh'`;
                router.push({ pathname: '/device/[deviceId]/terminal', params: { deviceId: id, cmd } });
              },
            },
          ]
        : []),
      { label: 'Remove', icon: 'trash-outline', destructive: true, onPress: () => act(c, 'rm') },
    ];
    actionSheet(actions, c.name);
  };

  const pull = async () => {
    const image = await prompt({ title: 'Pull image', placeholder: 'e.g. nginx:latest' });
    if (image?.trim()) {
      const sudo = device ? await withConnection(device, async (c) => dockerNeedsSudo(c)) : false;
      startTask(id, { title: `Pull ${image}`, command: `docker pull ${q(image.trim())}`, sudo });
    }
  };

  const containerList = containers.data ?? [];
  const running = containerList.filter((c) => c.state === 'running').length;

  return (
    <Screen
      refreshing={containers.refreshing || images.refreshing}
      onRefresh={() => (tab === 'containers' ? (containers.refresh(), stats.refresh()) : images.refresh())}
    >
      <Stack.Screen
        options={{
          title: 'Docker',
          headerRight: () => <IconButton icon="cloud-download-outline" onPress={pull} accessibilityLabel="Pull image" />,
        }}
      />
      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { value: 'containers', label: containers.data ? `Containers (${running}/${containerList.length})` : 'Containers' },
          { value: 'images', label: 'Images' },
        ]}
      />
      <View style={{ height: spacing.md }} />

      {tab === 'containers' && (
        <>
          <ErrorBanner error={containers.error} onRetry={containers.refresh} />
          {containers.loading && !containers.data ? (
            <Loading label="Loading containers…" />
          ) : containerList.length === 0 && !containers.error ? (
            <EmptyState icon="cube-outline" title="No containers" message="Pull an image or start a compose project on the Pi." />
          ) : (
            containerList.map((c) => {
              const s = stats.data?.[c.name];
              const color = c.state === 'running' ? t.success : c.state === 'paused' ? t.warning : c.state === 'restarting' ? t.warning : t.textFaint;
              const isBusy = busy?.startsWith(`${c.id}:`);
              return (
                <Card key={c.id} style={{ marginBottom: spacing.md }} onPress={() => menu(c)}>
                  <Row style={{ justifyContent: 'space-between' }}>
                    <Row style={{ flex: 1 }}>
                      <StatusDot color={color} size={10} />
                      <Body style={{ fontWeight: '600', flexShrink: 1 }} numberOfLines={1}>
                        {c.name}
                      </Body>
                      {c.composeProject && <Badge label={c.composeProject} color={t.info} />}
                    </Row>
                    {c.state === 'running' ? (
                      <IconButton icon="refresh" disabled={isBusy} onPress={() => act(c, 'restart')} accessibilityLabel="Restart" />
                    ) : (
                      <IconButton icon="play" color={t.success} disabled={isBusy} onPress={() => act(c, 'start')} accessibilityLabel="Start" />
                    )}
                  </Row>
                  <Muted numberOfLines={1} style={{ marginTop: 4 }}>
                    {c.image}
                  </Muted>
                  <Muted style={{ marginTop: 2, fontSize: 12 }}>{isBusy ? 'Working…' : c.status}</Muted>
                  {s && (
                    <Row style={{ marginTop: 8 }} gap={14}>
                      <Muted style={{ fontSize: 12 }}>CPU {s.cpu}</Muted>
                      <Muted style={{ fontSize: 12 }}>MEM {s.mem.split(' / ')[0]}</Muted>
                      <Muted style={{ fontSize: 12 }}>NET {s.net}</Muted>
                    </Row>
                  )}
                  {!!c.ports && (
                    <Muted numberOfLines={2} style={{ marginTop: 4, fontSize: 11, fontFamily: t.mono }}>
                      {c.ports}
                    </Muted>
                  )}
                </Card>
              );
            })
          )}
        </>
      )}

      {tab === 'images' && (
        <>
          <ErrorBanner error={images.error} onRetry={images.refresh} />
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
