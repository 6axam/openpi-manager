import { Ionicons } from '@expo/vector-icons';
import { router, Stack } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { actionSheet, confirm } from '../components/dialogs';
import { Text } from '../components/Text';
import { Badge, Button, EmptyState, IconButton, Muted, Row, Screen } from '../components/ui';
import { disconnect, getConnection, needsHostKeyTrust, useConnStore } from '../lib/ssh/manager';
import { useAppStore } from '../lib/store/appStore';
import type { Device } from '../lib/types';
import { radius, spacing, useTheme } from '../theme';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const BERRY = require('../../assets/brand/berry.png');

function timeAgo(ts?: number) {
  if (!ts) return 'never';
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

/** The "photo" of a listing card: a soft gradient in the device color. */
function DeviceArt({ device, height = 150 }: { device: Device; height?: number }) {
  const t = useTheme();
  const isPi = !device.lastModel || /raspberry/i.test(device.lastModel);
  const id = `g-${device.id}`;
  return (
    <View style={{ height, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: t.surfaceAlt }}>
      <Svg width="100%" height="100%" style={[StyleSheet.absoluteFill, { zIndex: 0 }]}>
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={device.color} stopOpacity={t.dark ? 0.35 : 0.16} />
            <Stop offset="1" stopColor={device.color} stopOpacity={t.dark ? 0.12 : 0.04} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
      {/* zIndex: on Android the SVG layer otherwise paints over its siblings */}
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', zIndex: 1 }}>
        {isPi ? (
          <Image source={BERRY} style={{ width: height * 0.55, height: height * 0.55 }} resizeMode="contain" />
        ) : (
          <Ionicons name="server-outline" size={height * 0.4} color={device.color} />
        )}
      </View>
    </View>
  );
}

function DeviceCard({ device, index, count }: { device: Device; index: number; count: number }) {
  const t = useTheme();
  const status = useConnStore((s) => s.status[device.id] ?? 'idle');
  const error = useConnStore((s) => s.errors[device.id]);
  const { removeDevice, moveDevice } = useAppStore.getState();

  const color = status === 'connected' ? t.success : status === 'connecting' ? t.warning : status === 'error' ? t.danger : t.textFaint;
  const label = status === 'connected' ? 'Online' : status === 'connecting' ? 'Connecting' : status === 'error' ? 'Unreachable' : 'Not connected';

  const menu = () =>
    actionSheet(
      [
        { label: 'Edit device', icon: 'create-outline', onPress: () => router.push({ pathname: '/device-form', params: { id: device.id } }) },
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
    <Pressable onPress={() => router.push(`/device/${device.id}`)} onLongPress={menu} style={({ pressed }) => [{ marginBottom: spacing.xl }, pressed && { opacity: 0.9 }]}>
      <View>
        <DeviceArt device={device} />
        <View style={{ position: 'absolute', top: 12, left: 12 }}>
          <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: t.surface, paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.pill }, t.shadowSoft]}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />
            <Text style={{ color: t.text, fontSize: 13, fontWeight: '600' }}>{label}</Text>
          </View>
        </View>
        <View style={{ position: 'absolute', top: 8, right: 8 }}>
          <IconButton icon="ellipsis-horizontal" size={18} filled onPress={menu} accessibilityLabel="Device options" />
        </View>
      </View>
      <View style={{ marginTop: 12, paddingHorizontal: 2 }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Text numberOfLines={1} style={{ color: t.text, fontSize: 17, fontWeight: '600', flexShrink: 1 }}>
            {device.name}
          </Text>
          {device.demo && <Badge label="DEMO" color={t.info} />}
        </Row>
        <Muted numberOfLines={1} style={{ marginTop: 2, fontSize: 15 }}>
          {device.username}@{device.host}
          {device.port !== 22 ? `:${device.port}` : ''}
        </Muted>
        <Muted numberOfLines={1} style={{ marginTop: 2, fontSize: 15 }}>
          {status === 'error' && error ? error : device.lastModel ?? `Last seen ${timeAgo(device.lastSeenAt)}`}
        </Muted>
      </View>
    </Pressable>
  );
}

export default function DevicesScreen() {
  const t = useTheme();
  const devices = useAppStore((s) => s.devices);
  const statuses = useConnStore((s) => s.status);
  const addDemoDevice = useAppStore((s) => s.addDemoDevice);
  const [refreshing, setRefreshing] = useState(false);

  const probe = useCallback(async () => {
    setRefreshing(true);
    await Promise.allSettled(devices.filter((d) => !needsHostKeyTrust(d)).map((d) => getConnection(d)));
    setRefreshing(false);
  }, [devices]);

  useEffect(() => {
    // Connect in the background so opening a device is instant. Devices that
    // still need their host key confirmed connect when opened instead.
    const status = useConnStore.getState().status;
    devices
      .filter((d) => (!status[d.id] || status[d.id] === 'idle') && !needsHostKeyTrust(d))
      .forEach((d) => getConnection(d).catch(() => {}));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [devices.length]);

  const online = devices.filter((d) => statuses[d.id] === 'connected').length;
  const subtitle = devices.length
    ? `${online} of ${devices.length} online`
    : 'Manage your Raspberry Pi over SSH. Free, open source, nothing to install on the Pi.';

  return (
    <>
      <Stack.Screen
        options={{
          headerRight: () => (
            <Row gap={8}>
              <IconButton icon="key-outline" onPress={() => router.push('/keys')} accessibilityLabel="SSH keys" />
              <IconButton icon="settings-outline" onPress={() => router.push('/settings')} accessibilityLabel="Settings" />
            </Row>
          ),
        }}
      />
      <Screen refreshing={refreshing} onRefresh={devices.length ? probe : undefined} title={devices.length ? greeting() : 'OpenPi Manager'} subtitle={subtitle}>
        {devices.length === 0 ? (
          <View>
            <View style={{ alignItems: 'center', marginTop: spacing.lg }}>
              <Image source={BERRY} style={{ width: 132, height: 132 }} resizeMode="contain" />
            </View>
            <EmptyState
              icon="add"
              title="Add your first Pi"
              message="You'll need its IP address or hostname (e.g. raspberrypi.local) and your SSH login."
              action={
                <View style={{ gap: 12, width: 280 }}>
                  <Button title="Add a device" onPress={() => router.push('/device-form')} />
                  <Button title="Explore the demo Pi" variant="secondary" onPress={addDemoDevice} />
                </View>
              }
            />
          </View>
        ) : (
          <>
            {devices.map((d, i) => (
              <DeviceCard key={d.id} device={d} index={i} count={devices.length} />
            ))}
            <Pressable
              onPress={() => router.push('/device-form')}
              style={({ pressed }) => [
                { borderWidth: 1.5, borderStyle: 'dashed', borderColor: t.borderStrong, borderRadius: radius.lg, paddingVertical: 28, alignItems: 'center', gap: 8 },
                pressed && { backgroundColor: t.surfaceAlt },
              ]}
            >
              <Ionicons name="add-circle-outline" size={28} color={t.text} />
              <Text style={{ color: t.text, fontSize: 16, fontWeight: '600' }}>Add another device</Text>
            </Pressable>
            {!devices.some((d) => d.demo) && <Button title="Add the demo Pi" variant="ghost" onPress={addDemoDevice} style={{ marginTop: spacing.md, alignSelf: 'center' }} />}
          </>
        )}
        <Row style={{ justifyContent: 'center', marginTop: 36 }} gap={6}>
          <Ionicons name="heart" size={12} color={t.primary} />
          <Muted style={{ fontSize: 13 }}>Free & open source · no subscriptions, ever</Muted>
        </Row>
      </Screen>
    </>
  );
}
