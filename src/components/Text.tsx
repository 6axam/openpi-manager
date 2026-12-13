import React from 'react';
import { Text as RNText, StyleSheet, TextProps, TextStyle } from 'react-native';

/**
 * App-wide Text: applies DM Sans and maps fontWeight to the matching font file
 * (custom fonts on Android ignore fontWeight otherwise). Monospace text keeps
 * its own fontFamily.
 */
export const FONT = {
  regular: 'DMSans_400Regular',
  medium: 'DMSans_500Medium',
  semibold: 'DMSans_600SemiBold',
  bold: 'DMSans_700Bold',
} as const;

const WEIGHT: Record<string, string> = {
  '100': FONT.regular,
  '200': FONT.regular,
  '300': FONT.regular,
  '400': FONT.regular,
  normal: FONT.regular,
  '500': FONT.medium,
  '600': FONT.semibold,
  '700': FONT.bold,
  bold: FONT.bold,
  '800': FONT.bold,
  '900': FONT.bold,
};

export function fontFor(style: TextStyle | undefined): TextStyle {
  if (style?.fontFamily) return {};
  return { fontFamily: WEIGHT[String(style?.fontWeight ?? '400')] ?? FONT.regular, fontWeight: undefined };
}

export function Text({ style, ...props }: TextProps) {
  const flat = StyleSheet.flatten(style) as TextStyle | undefined;
  return <RNText {...props} style={[flat, fontFor(flat)]} />;
}
