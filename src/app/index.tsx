import { Ionicons } from '@expo/vector-icons';
import { router, Stack } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';

import { actionSheet, confirm } from '../components/dialogs';
import { Badge, Body, Button, Card, EmptyState, IconButton, Muted, Row, Screen, SectionLabel, StatusDot } from '../components/ui';
import { disconnect, getConnection, needsHostKeyTrust, useConnStore } from '../lib/ssh/manager';
import { useAppStore } from '../lib/store/appStore';
import type { Device } from '../lib/types';
import { spacing, useTheme } from '../theme';

function timeAgo(ts?: number) {
  if (!ts) return 'never';
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

function DeviceCard({ device, index, count }: { device: Device; index: number; count: number }) {
  const t = useTheme();
  const status = useConnStore((s) => s.status[device.id] ?? 'idle');
  const error = useConnStore((s) => s.errors[device.id]);
  const { removeDevice, moveDevice } = useAppStore.getState();

  const color =
    status === 'connected' ? t.success : status === 'connecting' ? t.warning : status === 'error' ? t.danger : t.textFaint;
  const label =
    status === 'connected' ? 'Online' : status === 'connecting' ? 'Connecting…' : status === 'error' ? 'Unreachable' : 'Not connected';

  const menu = () =>
    actionSheet(
      [
        { label: 'Edit', icon: 'create-outline', onPress: () => router.push({ pathname: '/device-form', params: { id: device.id } }) },
        { label: 'Open terminal', icon: 'terminal-outline', onPress: () => router.push(`/device/${device.id}/terminal`) },
        ...(index > 0 ? [{ label: 'Move up', icon: 'arrow-up' as const, onPress: () => moveDevice(device.id, -1) }] : []),
        ...(index < count - 1 ? [{ label: 'Move down', icon: 'arrow-down' as const, onPress: () => moveDevice(device.id, 1) }] : []),
        { label: 'Disconnect', icon: 'power-outline', onPress: () => disconnect(device.id) },
        {
          label: 'Remove device',
          icon: 'trash-outline',
          destructive: true,
          onPress: async () => {
            if (await confirm({ title: `Remove ${device.name}?`, message: 'Saved credentials for this device will be deleted from this phone.', confirmText: 'Remove', destructive: true })) {
              disconnect(device.id);
              removeDevice(device.id);
            }
          },
        },
      ],
      device.name
    );

  return (
    <Card onPress={() => router.push(`/device/${device.id}`)} onLongPress={menu} style={{ marginBottom: spacing.md, paddingLeft: spacing.lg + 6 }}>
      <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 5, backgroundColor: device.color }} />
      <Row style={{ justifyContent: 'space-between' }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Row>
            <Body style={{ fontWeight: '700', fontSize: 17 }} numberOfLines={1}>
              {device.name}
            </Body>
            {device.demo && <Badge label="DEMO" color={t.info} />}
          </Row>
          <Muted style={{ marginTop: 2 }} numberOfLines={1}>
            {device.username}@{device.host}
            {device.port !== 22 ? `:${device.port}` : ''}
          </Muted>
        </View>
        <IconButton icon="ellipsis-horizontal" color={t.textMuted} onPress={menu} accessibilityLabel="Device options" />
      </Row>
      <Row style={{ marginTop: spacing.md, justifyContent: 'space-between' }}>
        <Row gap={6}>
          <StatusDot color={color} />
          <Muted style={{ color }}>{label}</Muted>
        </Row>
        <Muted numberOfLines={1} style={{ flexShrink: 1, marginLeft: 12 }}>
          {device.lastModel ?? `Seen ${timeAgo(device.lastSeenAt)}`}
        </Muted>
      </Row>
      {status === 'error' && error && (
        <Muted numberOfLines={2} style={{ color: t.danger, marginTop: 6, fontSize: 12 }}>
          {error}
        </Muted>
      )}
    </Card>
  );
}

export default function DevicesScreen() {
  const t = useTheme();
  const devices = useAppStore((s) => s.devices);
  const addDemoDevice = useAppStore((s) => s.addDemoDevice);
  const [refreshing, setRefreshing] = useState(false);

  const probe = useCallback(async () => {
    setRefreshing(true);
    await Promise.allSettled(devices.filter((d) => !needsHostKeyTrust(d)).map((d) => getConnection(d)));
    setRefreshing(false);
  }, [devices]);

  useEffect(() => {
    // Connect in the background so opening a device is instant.
    const status = useConnStore.getState().status;
    // Devices that still need their host key confirmed connect when opened instead.
    devices
      .filter((d) => (!status[d.id] || status[d.id] === 'idle') && !needsHostKeyTrust(d))
      .forEach((d) => getConnection(d).catch(() => {}));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [devices.length]);

  return (
    <>
      <Stack.Screen
        options={{
          headerRight: () => (
            <Row gap={4}>
              <IconButton icon="key-outline" onPress={() => router.push('/keys')} accessibilityLabel="SSH keys" />
              <IconButton icon="settings-outline" onPress={() => router.push('/settings')} accessibilityLabel="Settings" />
            </Row>
          ),
        }}
      />
      <Screen refreshing={refreshing} onRefresh={devices.length ? probe : undefined}>
        {devices.length === 0 ? (
          <EmptyState
            icon="hardware-chip-outline"
            title="No devices yet"
            message="Add your Raspberry Pi with its IP address or hostname (e.g. raspberrypi.local). Everything is free, open source and runs over plain SSH — nothing to install on the Pi."
            action={
              <View style={{ gap: 10, width: 260 }}>
                <Button title="Add a device" icon="add" onPress={() => router.push('/device-form')} />
                <Button title="Try the demo Pi" icon="play-outline" variant="secondary" onPress={addDemoDevice} />
              </View>
            }
          />
        ) : (
          <>
            <SectionLabel right={<Muted>{devices.length} device{devices.length === 1 ? '' : 's'}</Muted>}>Your devices</SectionLabel>
            {devices.map((d, i) => (
              <DeviceCard key={d.id} device={d} index={i} count={devices.length} />
            ))}
            <Button title="Add device" icon="add" variant="secondary" onPress={() => router.push('/device-form')} style={{ marginTop: spacing.sm }} />
            {!devices.some((d) => d.demo) && (
              <Button title="Add demo device" variant="ghost" onPress={addDemoDevice} style={{ marginTop: spacing.sm }} />
            )}
          </>
        )}
        <Row style={{ justifyContent: 'center', marginTop: 32 }} gap={6}>
          <Ionicons name="heart" size={12} color={t.primary} />
          <Muted style={{ fontSize: 12 }}>Free & open source · no subscriptions, ever</Muted>
        </Row>
      </Screen>
    </>
  );
}
