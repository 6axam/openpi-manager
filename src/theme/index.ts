import { Platform, useColorScheme, ViewStyle } from 'react-native';

import { useAppStore } from '../lib/store/appStore';

/** Warm paper, graphite surfaces and a small red accent. */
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
  accent: string;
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
  bg: '#F3F2EE',
  surface: '#FFFEFB',
  surfaceAlt: '#E8E7E3',
  border: '#DAD9D5',
  borderStrong: '#A5A4A0',
  text: '#191919',
  textMuted: '#666563',
  textFaint: '#797875',
  accent: '#D71920',
  primary: '#303030',
  primaryPressed: '#484848',
  primaryText: '#FFFFFF',
  ink: '#191919',
  inkText: '#FFFFFF',
  board: '#212122',
  boardHi: '#303031',
  boardText: '#F8F7F3',
  boardMuted: '#BDBCB8',
  via: '#49494A',
  gold: '#D3D2CD',
  success: '#218253',
  warning: '#B56709',
  danger: '#C9252D',
  info: '#326BA1',
  mono,
  shadow: {
    shadowColor: '#171717',
    shadowOpacity: 0.1,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 3,
  },
  shadowSoft: {
    shadowColor: '#171717',
    shadowOpacity: 0.08,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
};

export const darkTheme: Theme = {
  ...lightTheme,
  dark: true,
  bg: '#101011',
  surface: '#1C1C1D',
  surfaceAlt: '#29292A',
  border: '#363637',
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
  board: '#242425',
  boardHi: '#323233',
  via: '#484849',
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
