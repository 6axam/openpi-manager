import React from 'react';
import { View } from 'react-native';

import { Text } from './Text';
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from 'react-native-svg';

import { useTheme } from '../theme';

export function levelColor(pct: number, t: ReturnType<typeof useTheme>, warn = 70, crit = 85) {
  return pct >= crit ? t.danger : pct >= warn ? t.warning : t.success;
}

export function Gauge({
  value,
  label,
  display,
  size = 84,
  color,
  sub,
}: {
  value: number;
  label: string;
  display: string;
  size?: number;
  color?: string;
  sub?: string;
}) {
  const t = useTheme();
  const stroke = 8;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, value || 0));
  const col = color ?? levelColor(pct, t);
  return (
    <View style={{ alignItems: 'center', width: size + 8 }}>
      <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
        <Svg width={size} height={size} style={{ position: 'absolute' }}>
          <Circle cx={size / 2} cy={size / 2} r={r} stroke={t.surfaceAlt} strokeWidth={stroke} fill="none" />
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke={col}
            strokeWidth={stroke}
            fill="none"
            strokeDasharray={`${c} ${c}`}
            strokeDashoffset={c * (1 - pct / 100)}
            strokeLinecap="round"
            rotation={-90}
            origin={`${size / 2}, ${size / 2}`}
          />
        </Svg>
        <Text style={{ color: t.text, fontWeight: '700', fontSize: size > 70 ? 16 : 13 }}>{display}</Text>
      </View>
      <Text style={{ color: t.textMuted, fontSize: 12, marginTop: 6, fontWeight: '600' }}>{label}</Text>
      {sub && <Text style={{ color: t.textFaint, fontSize: 11, marginTop: 1 }}>{sub}</Text>}
    </View>
  );
}

export function Sparkline({
  data,
  width,
  height = 48,
  color,
  max,
  min = 0,
}: {
  data: number[];
  width: number;
  height?: number;
  color?: string;
  max?: number;
  min?: number;
}) {
  const t = useTheme();
  const col = color ?? t.primary;
  if (width <= 0) return <View style={{ height }} />;
  const points = data.length > 1 ? data : [data[0] ?? 0, data[0] ?? 0];
  const hi = max ?? Math.max(1, ...points);
  const lo = min;
  const stepX = width / (points.length - 1);
  const y = (v: number) => height - 2 - ((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo || 1)) * (height - 4);
  const line = points.map((v, i) => `${i === 0 ? 'M' : 'L'}${(i * stepX).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const area = `${line} L${width},${height} L0,${height} Z`;
  const id = `g${col.replace('#', '')}`;
  return (
    <Svg width={width} height={height}>
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={col} stopOpacity={0.35} />
          <Stop offset="1" stopColor={col} stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <Path d={area} fill={`url(#${id})`} />
      <Path d={line} stroke={col} strokeWidth={2} fill="none" strokeLinejoin="round" />
    </Svg>
  );
}

export function Bar({ value, color, height = 6 }: { value: number; color?: string; height?: number }) {
  const t = useTheme();
  const pct = Math.max(0, Math.min(100, value || 0));
  return (
    <View style={{ height, borderRadius: height / 2, backgroundColor: t.surfaceAlt, overflow: 'hidden' }}>
      <View style={{ width: `${pct}%`, height, backgroundColor: color ?? levelColor(pct, t), borderRadius: height / 2 }} />
    </View>
  );
}

/** Sparkline that fills its container's width. */
export function AutoSparkline(props: Omit<React.ComponentProps<typeof Sparkline>, 'width'>) {
  const [width, setWidth] = React.useState(0);
  return (
    <View onLayout={(e) => setWidth(Math.floor(e.nativeEvent.layout.width))} style={{ width: '100%' }}>
      <Sparkline {...props} width={width} />
    </View>
  );
}

/** A labelled live metric with value and history chart. */
export function MetricChart({
  label,
  value,
  data,
  color,
  max,
  min,
  height = 44,
}: {
  label: string;
  value: string;
  data: number[];
  color?: string;
  max?: number;
  min?: number;
  height?: number;
}) {
  const t = useTheme();
  return (
    <View style={{ marginBottom: 12 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
        <Text style={{ color: t.textMuted, fontSize: 13, fontWeight: '600' }}>{label}</Text>
        <Text style={{ color: t.text, fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'] }}>{value}</Text>
      </View>
      <AutoSparkline data={data.length ? data : [0]} color={color} max={max} min={min} height={height} />
    </View>
  );
}

/** Keep a rolling window of values; push returns the new array. */
export function pushHistory(list: number[], value: number, size = 40): number[] {
  const next = list.length >= size ? list.slice(list.length - size + 1) : list.slice();
  next.push(value);
  return next;
}
