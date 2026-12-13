import { Platform, useColorScheme } from 'react-native';

import { useAppStore } from '../lib/store/appStore';

export interface Theme {
  dark: boolean;
  bg: string;
  surface: string;
  surfaceAlt: string;
  border: string;
  text: string;
  textMuted: string;
  textFaint: string;
  primary: string;
  primaryText: string;
  success: string;
  warning: string;
  danger: string;
  info: string;
  mono: string;
}

const RASPBERRY = '#C51A4A';

export const lightTheme: Theme = {
  dark: false,
  bg: '#F4F5F7',
  surface: '#FFFFFF',
  surfaceAlt: '#EEF0F3',
  border: '#DFE2E7',
  text: '#11151C',
  textMuted: '#59606B',
  textFaint: '#8C939E',
  primary: RASPBERRY,
  primaryText: '#FFFFFF',
  success: '#1F9D55',
  warning: '#C7861B',
  danger: '#D93636',
  info: '#2F6FEB',
  mono: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' })!,
};

export const darkTheme: Theme = {
  ...lightTheme,
  dark: true,
  bg: '#0B0D11',
  surface: '#15181E',
  surfaceAlt: '#1E222A',
  border: '#2A2F38',
  text: '#ECEFF4',
  textMuted: '#A3AAB5',
  textFaint: '#6B7280',
  primary: '#E5336A',
  success: '#3FB950',
  warning: '#E3A532',
  danger: '#F85149',
  info: '#58A6FF',
};

export function useTheme(): Theme {
  const scheme = useColorScheme();
  const mode = useAppStore((s) => s.settings.themeMode);
  const dark = mode === 'system' ? scheme !== 'light' : mode === 'dark';
  return dark ? darkTheme : lightTheme;
}

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 };
export const radius = { sm: 8, md: 12, lg: 16, pill: 999 };
