import { Ionicons } from '@expo/vector-icons';
import { router, Stack } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { Image, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionTile, BoardCard, Led, PinHeader, SilkChip } from '../components/board';
import { actionSheet, confirm } from '../components/dialogs';
import { Text } from '../components/Text';
import { Button, IconButton, Muted, Row, SectionLabel } from '../components/ui';
import { disconnect, getConnection, needsHostKeyTrust, useConnStore } from '../lib/ssh/manager';
import { useAppStore } from '../lib/store/appStore';
import type { Device } from '../lib/types';
import { radius, spacing, useTheme } from '../theme';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const BERRY = require('../../assets/brand/berry.png');

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

function timeAgo(ts?: number) {
  if (!ts) return 'never';
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

/** A tiny PCB with a status LED — the "avatar" of a device. */
function MiniBoard({ status }: { status: string }) {
  const t = useTheme();
  const led = status === 'connected' ? t.success : status === 'connecting' ? t.warning : status === 'error' ? t.danger : t.boardMuted;
  return (
    <View style={{ width: 52, height: 52, borderRadius: radius.md, backgroundColor: t.board, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: 20, height: 20, borderRadius: 4, backgroundColor: '#313132', borderWidth: 1, borderColor: '#656566' }} />
      <View style={{ position: 'absolute', top: 6, right: 6 }}>
        <Led color={led} size={6} />
      </View>
      <View style={{ position: 'absolute', bottom: 6, left: 8 }}>
        <PinHeader pins={4} rows={1} size={3} gap={2} />
      </View>
    </View>
  );
}

function DeviceRow({ device, index, count }: { device: Device; index: number; count: number }) {
  const t = useTheme();
  const status = useConnStore((s) => s.status[device.id] ?? 'idle');
  const error = useConnStore((s) => s.errors[device.id]);
  const { removeDevice, moveDevice } = useAppStore.getState();
  const statusColor = status === 'connected' ? t.success : status === 'connecting' ? t.warning : status === 'error' ? t.danger : t.textMuted;
  const statusLabel = status === 'connected' ? 'Online' : status === 'connecting' ? 'Connecting' : status === 'error' ? 'Unreachable' : 'Idle';

  const menu = () =>
    actionSheet(
      [
        { label: 'Edit board', icon: 'create-outline', onPress: () => router.push({ pathname: '/device-form', params: { id: device.id } }) },
        { label: 'Open terminal', icon: 'terminal-outline', onPress: () => router.push(`/device/${device.id}/terminal`) },
        ...(index > 0 ? [{ label: 'Move up', icon: 'arrow-up' as const, onPress: () => moveDevice(device.id, -1) }] : []),
        ...(index < count - 1 ? [{ label: 'Move down', icon: 'arrow-down' as const, onPress: () => moveDevice(device.id, 1) }] : []),
        { label: 'Disconnect', icon: 'power-outline', onPress: () => disconnect(device.id) },
        {
          label: 'Remove board',
          icon: 'trash-outline',
          destructive: true,
          onPress: async () => {
            if (await confirm({ title: `Remove ${device.name}?`, message: 'Saved credentials for this board will be deleted from this phone.', confirmText: 'Remove', destructive: true })) {
              disconnect(device.id);
              removeDevice(device.id);
            }
          },
        },
      ],
      device.name
    );

  return (
    <Pressable
      onPress={() => router.push(`/device/${device.id}`)}
      onLongPress={menu}
      style={({ pressed }) => [
        { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderRadius: radius.lg, backgroundColor: t.surface, marginBottom: spacing.sm + 2 },
        t.outline,
        pressed && { transform: [{ scale: 0.985 }] },
      ]}
    >
      <MiniBoard status={status} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ color: t.text, fontSize: 17, fontWeight: '600', letterSpacing: -0.4 }}>
          {device.name}
        </Text>
        <Text numberOfLines={1} style={{ color: t.textMuted, fontSize: 12, fontFamily: t.mono, marginTop: 3 }}>
          {status === 'error' && error ? error : `${device.lastModel?.replace(/ Model .*| Rev [\d.]+$/, '') ?? 'Linux'} · ${device.host}`}
        </Text>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 4 }}>
        <Text style={{ color: statusColor, fontSize: 13, fontWeight: '600' }}>{statusLabel}</Text>
        <Text style={{ color: t.textFaint, fontSize: 11, fontFamily: t.mono }}>{device.demo ? 'demo' : timeAgo(device.lastSeenAt)}</Text>
      </View>
      <Pressable onPress={menu} hitSlop={10} style={{ paddingLeft: 2 }}>
        <Ionicons name="ellipsis-vertical" size={16} color={t.textMuted} />
      </Pressable>
    </Pressable>
  );
}

export default function DevicesScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const devices = useAppStore((s) => s.devices);
  const statuses = useConnStore((s) => s.status);
  const addDemoDevice = useAppStore((s) => s.addDemoDevice);
  const [refreshing, setRefreshing] = useState(false);
  const [checkedAt, setCheckedAt] = useState(Date.now());

  const probe = useCallback(async () => {
    setRefreshing(true);
    await Promise.allSettled(devices.filter((d) => !needsHostKeyTrust(d)).map((d) => getConnection(d)));
    setCheckedAt(Date.now());
    setRefreshing(false);
  }, [devices]);

  useEffect(() => {
    // Connect in the background so opening a board is instant. Boards that
    // still need their host key confirmed connect when opened instead.
    const status = useConnStore.getState().status;
    devices.filter((d) => (!status[d.id] || status[d.id] === 'idle') && !needsHostKeyTrust(d)).forEach((d) => getConnection(d).catch(() => {}));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [devices.length]);

  const online = devices.filter((d) => statuses[d.id] === 'connected').length;
  const issues = devices.filter((d) => statuses[d.id] === 'error').length;

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, paddingTop: insets.top + spacing.md, paddingBottom: 60 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={probe} tintColor={t.primary} colors={[t.primary]} />}
      >
        {/* Top bar */}
        <Row style={{ justifyContent: 'space-between', marginBottom: spacing.lg }}>
          <Row gap={10} style={{ flex: 1, marginRight: spacing.sm }}>
            <View style={[{ width: 46, height: 46, borderRadius: radius.md, backgroundColor: t.surface, alignItems: 'center', justifyContent: 'center' }, t.outline]}>
              <Image source={BERRY} style={{ width: 28, height: 28, tintColor: t.accent }} resizeMode="contain" />
            </View>
            <View style={{ flexShrink: 1 }}>
              <Text style={{ color: t.textMuted, fontFamily: t.mono, fontSize: 11, letterSpacing: 0.7, textTransform: 'uppercase' }}>{greeting()}</Text>
              <Text style={{ color: t.text, fontSize: 18, fontWeight: '700', letterSpacing: -0.55 }}>OpenPi Manager</Text>
            </View>
          </Row>
          <Row gap={8}>
            <IconButton icon="key-outline" size={19} filled onPress={() => router.push('/keys')} accessibilityLabel="SSH keys" />
            <IconButton icon="settings-outline" size={19} filled onPress={() => router.push('/settings')} accessibilityLabel="Settings" />
          </Row>
        </Row>

        {/* Hero board */}
        <BoardCard style={{ minHeight: 200 }}>
          <SilkChip label={devices.length ? `Fleet · ${devices.length} board${devices.length === 1 ? '' : 's'}` : 'No boards yet'} led={online ? t.success : t.boardMuted} />
          {devices.length ? (
            <>
              <Text style={{ color: t.boardText, fontSize: 62, lineHeight: 68, fontWeight: '700', letterSpacing: -3, marginTop: 18, fontVariant: ['tabular-nums'] }}>
                {online}
                <Text style={{ color: t.boardMuted, fontWeight: '400' }}>/{devices.length}</Text>
              </Text>
              <Text style={{ color: t.boardMuted, fontSize: 14, marginTop: -2 }}>boards online{issues ? ` · ${issues} unreachable` : ''}</Text>
              <Row style={{ marginTop: 18, flexWrap: 'wrap' }} gap={6}>
                {devices.map((d) => {
                  const st = statuses[d.id];
                  return (
                    <View key={d.id} style={{ width: 14, height: 14, borderRadius: 4, backgroundColor: st === 'connected' ? t.success : st === 'error' ? t.danger : st === 'connecting' ? t.warning : '#FFFFFF22' }} />
                  );
                })}
              </Row>
            </>
          ) : (
            <>
              <Text style={{ color: t.boardText, fontSize: 36, lineHeight: 39, fontWeight: '700', letterSpacing: -1.5, marginTop: 18 }}>
                Plug in{'\n'}
                <Text style={{ color: t.boardMuted, fontWeight: '400' }}>your first Pi.</Text>
              </Text>
              <Text style={{ color: t.boardMuted, fontSize: 14, marginTop: 8, maxWidth: 230 }}>Plain SSH. Nothing to install on the board.</Text>
            </>
          )}
          <Row style={{ justifyContent: 'space-between', marginTop: 20, paddingTop: 14, borderTopWidth: 1, borderTopColor: '#FFFFFF24' }}>
            <Text style={{ color: t.boardMuted, fontSize: 11, fontFamily: t.mono, letterSpacing: 1 }}>{devices.length ? `CHECKED ${new Date(checkedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'GPIO 40 · SSH 22'}</Text>
            <Pressable
              onPress={() => router.push('/device-form')}
              style={({ pressed }) => [{ width: 52, height: 52, borderRadius: 26, backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center' }, pressed && { transform: [{ scale: 0.94 }] }]}
              accessibilityLabel="Add board"
            >
              <Ionicons name="add" size={26} color="#fff" />
            </Pressable>
          </Row>
        </BoardCard>

        {/* Quick actions */}
        <Row style={{ marginTop: spacing.lg }} gap={spacing.sm + 2}>
          <ActionTile icon="add" label="Add board" accent onPress={() => router.push('/device-form')} />
          <ActionTile icon="refresh" label="Check all" onPress={probe} />
          <ActionTile icon="key-outline" label="SSH keys" onPress={() => router.push('/keys')} />
          <ActionTile icon="play-outline" label="Demo" onPress={() => (devices.some((d) => d.demo) ? router.push('/device/demo') : addDemoDevice())} />
        </Row>

        {/* Boards */}
        {devices.length > 0 ? (
          <>
            <SectionLabel right={<Muted style={{ fontSize: 13 }}>{devices.length} total</Muted>}>Your boards</SectionLabel>
            {devices.map((d, i) => (
              <DeviceRow key={d.id} device={d} index={i} count={devices.length} />
            ))}
          </>
        ) : (
          <View style={{ marginTop: spacing.xl, gap: spacing.md }}>
            <Button title="Add a board" icon="add" onPress={() => router.push('/device-form')} />
            <Button title="Explore the demo board" variant="secondary" onPress={addDemoDevice} />
          </View>
        )}

        <Row style={{ justifyContent: 'center', marginTop: 36 }} gap={6}>
          <Ionicons name="leaf" size={12} color={t.primary} />
          <Muted style={{ fontSize: 12 }}>Free & open source · no subscriptions, ever</Muted>
        </Row>
      </ScrollView>
    </View>
  );
}
