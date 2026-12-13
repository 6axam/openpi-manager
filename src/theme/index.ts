import { Platform, useColorScheme, ViewStyle } from 'react-native';

import { useAppStore } from '../lib/store/appStore';

/**
 * "Board" design language: a calm light-grey canvas with soft raised tiles,
 * dark PCB-green hero cards with vias and gold pins, LED-green accents,
 * dot-matrix data and two-tone headings.
 */
export interface Theme {
  dark: boolean;
  /** Canvas behind everything */
  bg: string;
  /** Raised tiles */
  surface: string;
  /** Subtle fills (inactive chips, tracks) */
  surfaceAlt: string;
  border: string;
  borderStrong: string;
  text: string;
  /** Second line of two-tone headings, decimals, secondary labels */
  textMuted: string;
  textFaint: string;
  /** LED green — the single accent */
  primary: string;
  primaryPressed: string;
  primaryText: string;
  /** Near-black for active pills, primary buttons */
  ink: string;
  inkText: string;
  /** PCB (solder mask) colors for hero cards */
  board: string;
  boardHi: string;
  boardText: string;
  boardMuted: string;
  via: string;
  gold: string;
  success: string;
  warning: string;
  danger: string;
  info: string;
  mono: string;
  shadow: ViewStyle;
  shadowSoft: ViewStyle;
}

const mono = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' })!;

export const lightTheme: Theme = {
  dark: false,
  bg: '#ECEDE9',
  surface: '#F9F9F7',
  surfaceAlt: '#E3E5E0',
  border: '#DADCD6',
  borderStrong: '#A9ADA5',
  text: '#0E100E',
  textMuted: '#9A9E97',
  textFaint: '#B7BBB3',
  primary: '#22B35E',
  primaryPressed: '#1C9A50',
  primaryText: '#FFFFFF',
  ink: '#0E100E',
  inkText: '#FFFFFF',
  board: '#0F3B2B',
  boardHi: '#145039',
  boardText: '#F3F7F2',
  boardMuted: '#8FB5A3',
  via: '#2C6A50',
  gold: '#D9B44A',
  success: '#22B35E',
  warning: '#E08A1E',
  danger: '#E5484D',
  info: '#3E8EDE',
  mono,
  shadow: {
    shadowColor: '#2B3328',
    shadowOpacity: 0.1,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 3,
  },
  shadowSoft: {
    shadowColor: '#2B3328',
    shadowOpacity: 0.08,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
};

export const darkTheme: Theme = {
  ...lightTheme,
  dark: true,
  bg: '#0A0D0B',
  surface: '#141915',
  surfaceAlt: '#1D241F',
  border: '#26302A',
  borderStrong: '#3D4A41',
  text: '#F1F4F0',
  textMuted: '#7D8A80',
  textFaint: '#56625A',
  primary: '#34D27A',
  primaryPressed: '#22B35E',
  ink: '#F1F4F0',
  inkText: '#0A0D0B',
  board: '#0E3427',
  boardHi: '#13452F',
  via: '#245A43',
  shadow: { shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 3 },
  shadowSoft: { shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 1 },
};

export function useTheme(): Theme {
  const scheme = useColorScheme();
  const mode = useAppStore((s) => s.settings.themeMode);
  const dark = mode === 'system' ? scheme === 'dark' : mode === 'dark';
  return dark ? darkTheme : lightTheme;
}

export const spacing = { xs: 4, sm: 8, md: 12, lg: 20, xl: 28, xxl: 40 };
export const radius = { sm: 10, md: 16, lg: 24, xl: 30, pill: 999 };

/** Type scale (DM Sans), tight tracking for large sizes. */
export const type = {
  display: { fontSize: 34, lineHeight: 36, fontWeight: '600' as const, letterSpacing: -1.2 },
  title: { fontSize: 24, lineHeight: 28, fontWeight: '600' as const, letterSpacing: -0.6 },
  headline: { fontSize: 18, lineHeight: 24, fontWeight: '600' as const, letterSpacing: -0.3 },
  body: { fontSize: 16, lineHeight: 22, fontWeight: '400' as const },
  callout: { fontSize: 15, lineHeight: 20, fontWeight: '400' as const },
  subhead: { fontSize: 14, lineHeight: 20, fontWeight: '400' as const },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '400' as const },
  /** Silkscreen-style labels: uppercase mono */
  silk: { fontSize: 11, letterSpacing: 1.2, fontWeight: '600' as const },
};
