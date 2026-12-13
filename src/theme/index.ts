import { Platform, useColorScheme, ViewStyle } from 'react-native';

import { useAppStore } from '../lib/store/appStore';

/**
 * Design tokens. Inspired by clean consumer apps (Airbnb): white space, one
 * accent color, near-black text, soft shadows instead of hard borders, large
 * type for headings.
 */
export interface Theme {
  dark: boolean;
  bg: string;
  surface: string;
  surfaceAlt: string;
  /** Hairline separators */
  border: string;
  /** Input/outline borders (stronger) */
  borderStrong: string;
  text: string;
  textMuted: string;
  textFaint: string;
  primary: string;
  primaryPressed: string;
  primaryText: string;
  /** Near-black used for secondary emphasis (outline buttons, active chips) */
  ink: string;
  inkText: string;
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
  bg: '#FFFFFF',
  surface: '#FFFFFF',
  surfaceAlt: '#F7F7F7',
  border: '#EBEBEB',
  borderStrong: '#B0B0B0',
  text: '#222222',
  textMuted: '#6A6A6A',
  textFaint: '#929292',
  primary: '#E31C5F',
  primaryPressed: '#C81A53',
  primaryText: '#FFFFFF',
  ink: '#222222',
  inkText: '#FFFFFF',
  success: '#008A05',
  warning: '#C13515',
  danger: '#C13515',
  info: '#2F6FEB',
  mono,
  shadow: {
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 5,
  },
  shadowSoft: {
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
};

// Warnings use amber in light mode too; Airbnb's "error red" doubles as danger.
lightTheme.warning = '#B35C00';

export const darkTheme: Theme = {
  ...lightTheme,
  dark: true,
  bg: '#0E0E10',
  surface: '#18181B',
  surfaceAlt: '#232327',
  border: '#2C2C31',
  borderStrong: '#4A4A52',
  text: '#F4F4F5',
  textMuted: '#A1A1AA',
  textFaint: '#71717A',
  primary: '#FF385C',
  primaryPressed: '#E31C5F',
  ink: '#F4F4F5',
  inkText: '#0E0E10',
  success: '#34C759',
  warning: '#FFB020',
  danger: '#FF5A5F',
  info: '#5AA8FF',
  shadow: { shadowColor: '#000', shadowOpacity: 0.4, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 4 },
  shadowSoft: { shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 1 },
};

export function useTheme(): Theme {
  const scheme = useColorScheme();
  const mode = useAppStore((s) => s.settings.themeMode);
  const dark = mode === 'system' ? scheme === 'dark' : mode === 'dark';
  return dark ? darkTheme : lightTheme;
}

export const spacing = { xs: 4, sm: 8, md: 12, lg: 20, xl: 28, xxl: 40 };
export const radius = { sm: 8, md: 12, lg: 16, xl: 24, pill: 999 };

/** Type scale (DM Sans). */
export const type = {
  display: { fontSize: 30, lineHeight: 36, fontWeight: '700' as const, letterSpacing: -0.4 },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '600' as const, letterSpacing: -0.2 },
  headline: { fontSize: 18, lineHeight: 24, fontWeight: '600' as const },
  body: { fontSize: 16, lineHeight: 22, fontWeight: '400' as const },
  callout: { fontSize: 15, lineHeight: 20, fontWeight: '400' as const },
  subhead: { fontSize: 14, lineHeight: 20, fontWeight: '400' as const },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '400' as const },
};
