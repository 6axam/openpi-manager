import { Platform, StyleSheet, TextStyle, useColorScheme, ViewStyle } from 'react-native';

import { useAppStore } from '../lib/store/appStore';

/** Warm paper, graphite surfaces and a small red accent. */
export interface Theme {
  dark: boolean;
  /** Canvas behind everything */
  bg: string;
  /** Card surface */
  surface: string;
  /** Subtle fills (inactive chips, tracks) */
  surfaceAlt: string;
  border: string;
  borderStrong: string;
  text: string;
  /** Second line of two-tone headings, decimals, secondary labels */
  textMuted: string;
  textFaint: string;
  accent: string;
  primary: string;
  primaryPressed: string;
  primaryText: string;
  /** Near-black for active pills, primary buttons */
  ink: string;
  inkText: string;
  /** PCB (solder mask) colors for hero cards */
  board: string;
  boardText: string;
  boardMuted: string;
  pin: string;
  success: string;
  warning: string;
  danger: string;
  info: string;
  mono: string;
  outline: ViewStyle;
}

const lightBorder = '#D5D4CF';
const darkBorder = '#3B3B3C';
const outline = (borderColor: string): ViewStyle => ({ borderColor, borderWidth: StyleSheet.hairlineWidth });
const mono = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' })!;

export const lightTheme: Theme = {
  dark: false,
  bg: '#F3F2EE',
  surface: '#FFFEFB',
  surfaceAlt: '#E8E7E3',
  border: lightBorder,
  outline: outline(lightBorder),
  borderStrong: '#A5A4A0',
  text: '#191919',
  textMuted: '#666563',
  textFaint: '#706F6C',
  accent: '#D71920',
  primary: '#303030',
  primaryPressed: '#484848',
  primaryText: '#FFFFFF',
  ink: '#191919',
  inkText: '#FFFFFF',
  board: '#1D1D1E',
  boardText: '#F8F7F3',
  boardMuted: '#BDBCB8',
  pin: '#A7A7A4',
  success: '#218253',
  warning: '#B56709',
  danger: '#C9252D',
  info: '#326BA1',
  mono,
};

export const darkTheme: Theme = {
  ...lightTheme,
  dark: true,
  bg: '#101011',
  surface: '#1C1C1D',
  surfaceAlt: '#29292A',
  border: darkBorder,
  outline: outline(darkBorder),
  borderStrong: '#5F5F60',
  text: '#F5F4F0',
  textMuted: '#B5B4B0',
  textFaint: '#92918D',
  accent: '#FF5156',
  primaryText: '#141415',
  success: '#59C88A',
  warning: '#F2AE52',
  danger: '#FF6469',
  info: '#81B8E8',
  primary: '#E4E3DF',
  primaryPressed: '#C1C0BC',
  ink: '#F5F4F0',
  inkText: '#141415',
  board: '#232324',
};

export function useTheme(): Theme {
  const scheme = useColorScheme();
  const mode = useAppStore((s) => s.settings.themeMode);
  const dark = mode === 'system' ? scheme === 'dark' : mode === 'dark';
  return dark ? darkTheme : lightTheme;
}

export const spacing = { xs: 4, sm: 8, md: 12, lg: 20, xl: 28, xxl: 40 };
export const radius = { sm: 6, md: 10, lg: 14, xl: 18, pill: 999 };

/** Type scale (DM Sans), tight tracking for large sizes. */
export const type = {
  display: { fontSize: 38, lineHeight: 42, fontWeight: '700' as const, letterSpacing: -1.7 },
  title: { fontSize: 25, lineHeight: 30, fontWeight: '700' as const, letterSpacing: -0.85 },
  headline: { fontSize: 18, lineHeight: 24, fontWeight: '700' as const, letterSpacing: -0.45 },
  body: { fontSize: 16, lineHeight: 22, fontWeight: '400' as const },
  callout: { fontSize: 15, lineHeight: 20, fontWeight: '400' as const },
  subhead: { fontSize: 14, lineHeight: 20, fontWeight: '400' as const },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '400' as const },
  section: { fontFamily: mono, fontSize: 12, lineHeight: 17, fontWeight: '600' as const, textTransform: 'uppercase' as const, letterSpacing: 1.05 },
  metric: { fontSize: 23, fontWeight: '700' as const, letterSpacing: -0.85, fontVariant: ['tabular-nums'] as TextStyle['fontVariant'] },
  silk: { fontSize: 11, letterSpacing: 1.2, fontWeight: '600' as const },
};
