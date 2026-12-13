import { Stack } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, View } from 'react-native';

import { Text } from '../../../components/Text';

import { actionSheet, confirm } from '../../../components/dialogs';
import { Badge, Card, EmptyState, ErrorBanner, IconButton, InfoBanner, Loading, Muted, Row, Screen, SectionLabel } from '../../../components/ui';
import { useAction, useRemote } from '../../../lib/hooks';
import { detectGpioTool, HEADER, HeaderPin, PinCommand, PinState, readPins, setPin } from '../../../lib/pi/gpio';
import { radius, spacing, useTheme } from '../../../theme';

let warned = false;

export default function GpioScreen() {
  const t = useTheme();
  const [live, setLive] = useState(true);
  const tool = useRemote(detectGpioTool);
  const pins = useRemote((c) => (tool.data ? readPins(c, tool.data) : Promise.resolve({} as Record<number, PinState>)), [tool.data], {
    intervalMs: live ? 2000 : undefined,
    enabled: !!tool.data,
  });
  const { busy, run } = useAction();

  const apply = async (bcm: number, cmd: PinCommand) => {
    if (!warned) {
      const ok = await confirm({
        title: 'Change GPIO state?',
        message: 'Driving pins connected to other hardware can damage it. Only change pins you know are safe. Pins 0–1 (ID EEPROM) and 2–3 (I²C) are best left alone.',
        confirmText: 'I understand',
      });
      if (!ok) return;
      warned = true;
    }
    await run(`pin:${bcm}`, (c) => setPin(c, tool.data!, bcm, cmd));
    pins.refresh();
  };

  const menu = (pin: Extract<HeaderPin, { kind: 'gpio' }>) => {
    const s = pins.data?.[pin.bcm];
    actionSheet(
      [
        { label: 'Output · HIGH', icon: 'arrow-up-circle-outline', onPress: () => apply(pin.bcm, 'out-high') },
        { label: 'Output · LOW', icon: 'arrow-down-circle-outline', onPress: () => apply(pin.bcm, 'out-low') },
        { label: 'Input · pull-up', icon: 'enter-outline', onPress: () => apply(pin.bcm, 'in-pull-up') },
        { label: 'Input · pull-down', icon: 'enter-outline', onPress: () => apply(pin.bcm, 'in-pull-down') },
        { label: 'Input · no pull', icon: 'enter-outline', onPress: () => apply(pin.bcm, 'in-no-pull') },
      ],
      `GPIO${pin.bcm} (pin ${pin.physical})${s ? ` · ${s.func} · ${s.level ? 'HIGH' : 'LOW'}` : ''}`
    );
  };

  const renderPin = (pin: HeaderPin, side: 'left' | 'right') => {
    const s = pin.kind === 'gpio' ? pins.data?.[pin.bcm] : undefined;
    const dotColor = pin.kind === 'power' ? (pin.label === '5V' ? '#E5534B' : '#F0883E') : pin.kind === 'ground' ? '#444C56' : s ? (s.level ? t.success : t.textFaint) : t.border;
    const isOut = s?.mode === 'output';
    const content = (
      <View style={{ flexDirection: side === 'left' ? 'row-reverse' : 'row', alignItems: 'center', gap: 8, flex: 1 }}>
        <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: dotColor, alignItems: 'center', justifyContent: 'center', borderWidth: isOut ? 2 : 0, borderColor: t.text }}>
          <Text style={{ color: '#fff', fontSize: 10, fontWeight: '700' }}>{pin.physical}</Text>
        </View>
        <View style={{ flex: 1, alignItems: side === 'left' ? 'flex-end' : 'flex-start' }}>
          <Text numberOfLines={1} style={{ color: pin.kind === 'gpio' ? t.text : t.textMuted, fontWeight: '600', fontSize: 13 }}>
            {pin.label}
          </Text>
          {pin.kind === 'gpio' && (
            <Text numberOfLines={1} style={{ color: t.textFaint, fontSize: 10 }}>
              {s ? (s.mode === 'none' ? 'unused' : s.mode === 'alt' ? s.func : `${s.mode === 'output' ? 'OUT' : 'IN'}${s.pull && s.mode === 'input' ? ` ${s.pull}` : ''} · ${s.level ? 'HI' : 'LO'}`) : pin.alt ?? ''}
              {busy === `pin:${pin.bcm}` ? ' …' : ''}
            </Text>
          )}
        </View>
      </View>
    );
    if (pin.kind !== 'gpio') return <View style={{ flex: 1, paddingVertical: 5 }}>{content}</View>;
    return (
      <Pressable
        onPress={() => (isOut ? apply(pin.bcm, s?.level ? 'out-low' : 'out-high') : menu(pin))}
        onLongPress={() => menu(pin)}
        style={({ pressed }) => [{ flex: 1, paddingVertical: 5, borderRadius: radius.sm }, pressed && { backgroundColor: t.surfaceAlt }]}
      >
        {content}
      </Pressable>
    );
  };

  const rows: [HeaderPin, HeaderPin][] = [];
  for (let i = 0; i < HEADER.length; i += 2) rows.push([HEADER[i], HEADER[i + 1]]);

  return (
    <Screen title="GPIO" titleMuted="header" refreshing={pins.refreshing} onRefresh={pins.refresh}>
      <Stack.Screen
        options={{
          title: '',
          headerRight: () => <IconButton filled icon={live ? 'pause' : 'play'} onPress={() => setLive((l) => !l)} accessibilityLabel={live ? 'Pause live updates' : 'Resume live updates'} />,
        }}
      />
      <ErrorBanner error={tool.error ?? pins.error} onRetry={pins.refresh} />
      {tool.loading ? (
        <Loading />
      ) : !tool.data ? (
        <EmptyState icon="hardware-chip-outline" title="GPIO tools not found" message="Install them with: sudo apt install raspi-gpio (older OS) — newer Raspberry Pi OS includes pinctrl." />
      ) : (
        <>
          <InfoBanner>Tap an output pin to toggle it. Tap an input (or long-press any pin) to change its mode. Using {tool.data}.</InfoBanner>
          <Row gap={12} style={{ marginBottom: spacing.md, flexWrap: 'wrap' }}>
            <Badge label="HIGH" color={t.success} solid />
            <Badge label="LOW" color={t.textFaint} solid />
            <Badge label="5V" color="#E5534B" solid />
            <Badge label="3V3" color="#F0883E" solid />
            <Badge label="GND" color="#444C56" solid />
            <Muted style={{ fontSize: 11 }}>ringed = output</Muted>
          </Row>
          {pins.loading && !pins.data ? (
            <Loading />
          ) : (
            <Card style={{ paddingHorizontal: spacing.sm }}>
              {rows.map(([l, r]) => (
                <Row key={l.physical} gap={6}>
                  {renderPin(l, 'left')}
                  {renderPin(r, 'right')}
                </Row>
              ))}
            </Card>
          )}
          <SectionLabel>Note</SectionLabel>
          <Muted>
            Changes are temporary and reset on reboot. For persistent pin setup use dtoverlay / gpio= lines in config.txt (Config → Edit config.txt).
          </Muted>
        </>
      )}
    </Screen>
  );
}
