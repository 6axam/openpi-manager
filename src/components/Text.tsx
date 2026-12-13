import React, { createContext, useContext } from 'react';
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

/** Font of the enclosing Text, so nested spans inherit weight unless they set their own. */
const ParentFont = createContext<string | null>(null);

export function Text({ style, children, ...props }: TextProps) {
  const flat = StyleSheet.flatten(style) as TextStyle | undefined;
  const parent = useContext(ParentFont);
  const explicit = flat?.fontFamily || flat?.fontWeight !== undefined;
  const font = parent && !explicit ? { fontFamily: parent } : fontFor(flat);
  const family = (font.fontFamily as string | undefined) ?? flat?.fontFamily ?? parent ?? FONT.regular;
  return (
    <ParentFont.Provider value={family}>
      <RNText {...props} style={[flat, font]}>
        {children}
      </RNText>
    </ParentFont.Provider>
  );
}
