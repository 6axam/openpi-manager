/**
 * "Board" visual language: PCB hero cards with vias + gold header pins,
 * LED status dots, dot-matrix charts (rows of pins that light up), tick
 * gauges and a swipe-to-confirm slider for destructive actions.
 */
import { Ionicons } from '@expo/vector-icons';
import React, { ReactNode, useRef, useState } from 'react';
import { Animated, LayoutChangeEvent, PanResponder, Pressable, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import Svg, { Circle, Defs, Line, Pattern, Rect } from 'react-native-svg';

import { radius, spacing, type, useTheme } from '../theme';
import { Text } from './Text';
import { haptic, IconName } from './ui';

// ---------------------------------------------------------------- PCB card

/** Grid of vias (dots), like the copper holes on a PCB. */
export function ViaGrid({ color, gap = 14, r = 1.3, opacity = 1 }: { color: string; gap?: number; r?: number; opacity?: number }) {
  const id = `via-${gap}-${r}`;
  return (
    <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
      <Defs>
        <Pattern id={id} x="0" y="0" width={gap} height={gap} patternUnits="userSpaceOnUse">
          <Circle cx={gap / 2} cy={gap / 2} r={r} fill={color} opacity={opacity} />
        </Pattern>
      </Defs>
      <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
    </Svg>
  );
}

/** A strip of gold GPIO header pins. */
export function PinHeader({ pins = 20, rows = 2, size = 6, gap = 4, lit = [] as number[] }: { pins?: number; rows?: number; size?: number; gap?: number; lit?: number[] }) {
  const t = useTheme();
  return (
    <View style={{ gap }}>
      {Array.from({ length: rows }, (_, r) => (
        <View key={r} style={{ flexDirection: 'row', gap }}>
          {Array.from({ length: pins }, (_, i) => {
            const on = lit.includes(r * pins + i);
            return <View key={i} style={{ width: size, height: size, borderRadius: 1.5, backgroundColor: on ? t.accent : t.gold, opacity: on ? 1 : 0.85 }} />;
          })}
        </View>
      ))}
    </View>
  );
}

export function BoardCard({ children, style, onPress, pins = true }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; pins?: boolean }) {
  const t = useTheme();
  const body = (
    <View style={[{ backgroundColor: t.board, borderRadius: radius.xl, overflow: 'hidden', padding: spacing.lg }, t.shadow, style]}>
      <ViaGrid color={t.via} />
      {/* silkscreen trace accents */}
      <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
        <Line x1="0" y1="78%" x2="38%" y2="78%" stroke={t.boardHi} strokeWidth={2} />
        <Line x1="38%" y1="78%" x2="46%" y2="92%" stroke={t.boardHi} strokeWidth={2} />
        <Line x1="46%" y1="92%" x2="100%" y2="92%" stroke={t.boardHi} strokeWidth={2} />
      </Svg>
      {children}
      {pins && (
        <View style={{ position: 'absolute', right: spacing.lg, top: spacing.lg + 2 }} pointerEvents="none">
          <PinHeader pins={6} rows={2} size={5} gap={3} />
        </View>
      )}
    </View>
  );
  if (!onPress) return body;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => pressed && { transform: [{ scale: 0.99 }] }}>
      {body}
    </Pressable>
  );
}

/** Small uppercase silkscreen label in a pill, with an optional LED. */
export function SilkChip({ label, led, onBoard = true }: { label: string; led?: string; onBoard?: boolean }) {
  const t = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        alignSelf: 'flex-start',
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: radius.pill,
        backgroundColor: onBoard ? '#FFFFFF14' : t.surface,
        borderWidth: onBoard ? 1 : 0,
        borderColor: '#FFFFFF1F',
      }}
    >
      {led && <Led color={led} size={7} />}
      <Text style={[type.silk, { color: onBoard ? t.boardText : t.text, fontFamily: t.mono, fontSize: 10 }]}>{label.toUpperCase()}</Text>
    </View>
  );
}

export function Led({ color, size = 8 }: { color: string; size?: number }) {
  return (
    <View style={{ width: size * 2, height: size * 2, alignItems: 'center', justifyContent: 'center', marginHorizontal: -size / 2 }}>
      <View style={{ position: 'absolute', width: size * 2, height: size * 2, borderRadius: size, backgroundColor: color, opacity: 0.22 }} />
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />
    </View>
  );
}

// ---------------------------------------------------------------- typography

/** "48" + ".7" + "°C" — integer emphasised, decimals and unit muted. */
export function BigNumber({ value, unit, decimals = 1, size = 44, color, mutedColor }: { value: number | null; unit?: string; decimals?: number; size?: number; color?: string; mutedColor?: string }) {
  const t = useTheme();
  const c = color ?? t.text;
  const m = mutedColor ?? t.textMuted;
  if (value === null || !Number.isFinite(value)) return <Text style={{ fontSize: size, color: m, fontWeight: '600', letterSpacing: -1.5 }}>—</Text>;
  const fixed = value.toFixed(decimals);
  const [int, dec] = fixed.split('.');
  return (
    <Text style={{ fontSize: size, lineHeight: size * 1.1, color: c, fontWeight: '600', letterSpacing: -size * 0.04, fontVariant: ['tabular-nums'] }}>
      {int}
      {dec !== undefined && <Text style={{ color: m }}>.{dec}</Text>}
      {unit && <Text style={{ color: m, fontSize: size * 0.62 }}>{unit}</Text>}
    </Text>
  );
}

/** Two-line heading: strong first line, muted second line. */
export function TwoTone({ first, second, size = 34 }: { first: string; second?: string; size?: number }) {
  const t = useTheme();
  const s = { fontSize: size, lineHeight: size * 1.05, fontWeight: '600' as const, letterSpacing: -size * 0.035 };
  return (
    <View>
      <Text style={[s, { color: t.text }]}>{first}</Text>
      {!!second && <Text style={[s, { color: t.textMuted }]}>{second}</Text>}
    </View>
  );
}

// ---------------------------------------------------------------- data viz

/**
 * Dot-matrix bar chart: each column is a stack of "pins"; the number lit is
 * proportional to the value. The highlighted column glows green.
 */
export function DotBars({
  values,
  labels,
  max = 100,
  rows = 10,
  highlight,
  format = (v: number) => `${Math.round(v)}%`,
  dot = 7,
  gap = 4,
}: {
  values: number[];
  labels?: string[];
  max?: number;
  rows?: number;
  highlight?: number;
  format?: (v: number) => string;
  dot?: number;
  gap?: number;
}) {
  const t = useTheme();
  const hi = highlight ?? values.reduce((best, v, i) => (v > values[best] ? i : best), 0);
  return (
    <View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' }}>
        {values.map((v, i) => {
          const lit = Math.max(v > 0 ? 1 : 0, Math.round((Math.min(v, max) / max) * rows));
          const isHi = i === hi;
          return (
            <View key={i} style={{ alignItems: 'center' }}>
              {isHi && (
                <View style={{ backgroundColor: t.ink, paddingHorizontal: 7, paddingVertical: 3, borderRadius: radius.pill, marginBottom: 6 }}>
                  <Text style={{ color: t.inkText, fontSize: 11, fontWeight: '600', fontVariant: ['tabular-nums'] }}>{format(v)}</Text>
                </View>
              )}
              <View style={{ gap }}>
                {Array.from({ length: rows }, (_, r) => {
                  const on = rows - r <= lit;
                  return (
                    <View
                      key={r}
                      style={{
                        width: dot,
                        height: dot,
                        borderRadius: dot / 2,
                        backgroundColor: on ? (isHi ? t.accent : t.ink) : t.surfaceAlt,
                      }}
                    />
                  );
                })}
              </View>
              {labels?.[i] !== undefined && <Text style={{ color: isHi ? t.text : t.textMuted, fontSize: 11, marginTop: 8, fontWeight: isHi ? '600' : '400' }}>{labels[i]}</Text>}
            </View>
          );
        })}
      </View>
    </View>
  );
}

/** A row of pins filled to a percentage (like a progress bar). */
export function DotProgress({ value, count = 22, color, size = 6, onBoard }: { value: number; count?: number; color?: string; size?: number; onBoard?: boolean }) {
  const t = useTheme();
  const lit = Math.round((Math.max(0, Math.min(100, value)) / 100) * count);
  return (
    <View style={{ flexDirection: 'row', gap: size * 0.6, flexWrap: 'nowrap' }}>
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: i < lit ? color ?? t.ink : onBoard ? '#FFFFFF22' : t.surfaceAlt }} />
      ))}
    </View>
  );
}

/** Circular dial made of tick marks; ticks up to `value`% are dark, the last one green. */
export function TickGauge({ value, size = 120, ticks = 48, children, color }: { value: number; size?: number; ticks?: number; children?: ReactNode; color?: string }) {
  const t = useTheme();
  const pct = Math.max(0, Math.min(100, value || 0));
  const lit = Math.round((pct / 100) * ticks);
  const cx = size / 2;
  const r1 = size / 2 - 2;
  const r2 = r1 - size * 0.09;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        {Array.from({ length: ticks }, (_, i) => {
          const a = (i / ticks) * Math.PI * 2 - Math.PI / 2;
          const on = i < lit;
          const last = i === lit - 1;
          const long = i % 4 === 0;
          const rr2 = long ? r2 - 3 : r2;
          return (
            <Line
              key={i}
              x1={cx + r1 * Math.cos(a)}
              y1={cx + r1 * Math.sin(a)}
              x2={cx + rr2 * Math.cos(a)}
              y2={cx + rr2 * Math.sin(a)}
              stroke={last ? color ?? t.accent : on ? t.ink : t.border}
              strokeWidth={last ? 3 : 2}
              strokeLinecap="round"
            />
          );
        })}
      </Svg>
      {children}
    </View>
  );
}

// ---------------------------------------------------------------- controls

/** Quick action: a raised square tile with a round icon and a label. */
export function ActionTile({ icon, label, onPress, accent }: { icon: IconName; label: string; onPress?: () => void; accent?: boolean }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={() => {
        haptic();
        onPress?.();
      }}
      style={({ pressed }) => [
        { flex: 1, alignItems: 'center', paddingVertical: 14, borderRadius: radius.md + 4, backgroundColor: t.surface, gap: 8 },
        t.shadowSoft,
        pressed && { transform: [{ scale: 0.96 }] },
      ]}
    >
      <View style={[{ width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: accent ? t.primary : t.bg }]}>
        <Ionicons name={icon} size={20} color={accent ? t.primaryText : t.text} />
      </View>
      <Text style={{ color: t.text, fontSize: 12, fontWeight: '500' }} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * Swipe-to-confirm pill. Used for reboot/shutdown so they can't be triggered
 * by an accidental tap.
 */
export function SwipeButton({ label, onConfirm, icon = 'arrow-forward', color, disabled }: { label: string; onConfirm: () => void; icon?: IconName; color?: string; disabled?: boolean }) {
  const t = useTheme();
  const [width, setWidth] = useState(0);
  const x = useRef(new Animated.Value(0)).current;
  const KNOB = 48;
  const PAD = 6;
  const max = Math.max(0, width - KNOB - PAD * 2);
  const maxRef = useRef(0);
  maxRef.current = max;
  const knobColor = color ?? t.accent;

  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => !disabled,
      onMoveShouldSetPanResponder: (_, g) => !disabled && Math.abs(g.dx) > Math.abs(g.dy),
      onMoveShouldSetPanResponderCapture: (_, g) => !disabled && Math.abs(g.dx) > 6 && Math.abs(g.dx) > Math.abs(g.dy),
      // Don't let the surrounding ScrollView steal the drag.
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, g) => x.setValue(Math.max(0, Math.min(maxRef.current, g.dx))),
      onPanResponderRelease: (_, g) => {
        if (g.dx >= maxRef.current * 0.85) {
          haptic();
          Animated.timing(x, { toValue: maxRef.current, duration: 120, useNativeDriver: true }).start(() => {
            onConfirm();
            setTimeout(() => Animated.spring(x, { toValue: 0, useNativeDriver: true }).start(), 600);
          });
        } else {
          Animated.spring(x, { toValue: 0, useNativeDriver: true, bounciness: 6 }).start();
        }
      },
    })
  ).current;

  const labelOpacity = x.interpolate({ inputRange: [0, Math.max(1, max * 0.6)], outputRange: [1, 0], extrapolate: 'clamp' });

  return (
    <View
      onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
      style={{ height: KNOB + PAD * 2, borderRadius: radius.pill, backgroundColor: t.dark ? t.surfaceAlt : t.ink, justifyContent: 'center', opacity: disabled ? 0.5 : 1 }}
    >
      <Animated.View style={{ position: 'absolute', left: KNOB + PAD * 3, right: spacing.lg, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', opacity: labelOpacity }}>
        <Text style={{ color: t.dark ? t.text : t.inkText, fontSize: 15, fontWeight: '500' }}>{label}</Text>
        <Text style={{ color: '#FFFFFF55', fontSize: 15, letterSpacing: 2 }}>{'›››'}</Text>
      </Animated.View>
      <Animated.View
        {...responder.panHandlers}
        style={{ position: 'absolute', left: PAD, width: KNOB, height: KNOB, borderRadius: KNOB / 2, backgroundColor: knobColor, alignItems: 'center', justifyContent: 'center', transform: [{ translateX: x }] }}
      >
        <Ionicons name={icon} size={22} color="#fff" />
      </Animated.View>
    </View>
  );
}

/** Black/grey pill toggle (like Expense | Income). */
export function PillToggle<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', backgroundColor: t.surfaceAlt, borderRadius: radius.pill, padding: 4 }}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => {
              haptic();
              onChange(o.value);
            }}
            style={[{ flex: 1, alignItems: 'center', paddingVertical: 11, borderRadius: radius.pill }, active && { backgroundColor: t.ink }]}
          >
            <Text style={{ color: active ? t.inkText : t.textMuted, fontSize: 14, fontWeight: active ? '600' : '500' }} numberOfLines={1}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
