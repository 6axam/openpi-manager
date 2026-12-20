import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React, { ReactNode, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleProp,
  StyleSheet,
  Switch,
  TextInput,
  TextInputProps,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';

import { radius, spacing, Theme, type, useTheme } from '../theme';
import { FONT, Text } from './Text';

export type IconName = keyof typeof Ionicons.glyphMap;

export function haptic() {
  if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {});
}

// ---------- Typography ----------

type TextProps = { children?: ReactNode; style?: StyleProp<TextStyle>; numberOfLines?: number; selectable?: boolean };

/** Big page heading (Airbnb-style large title). */
export function Display({ children, style }: TextProps) {
  const t = useTheme();
  return <Text style={[type.display, { color: t.text }, style]}>{children}</Text>;
}

export function Title({ children, style }: TextProps) {
  const t = useTheme();
  return <Text style={[type.title, { color: t.text }, style]}>{children}</Text>;
}

export function H2({ children, style, numberOfLines }: TextProps) {
  const t = useTheme();
  return (
    <Text numberOfLines={numberOfLines} style={[type.headline, { color: t.text }, style]}>
      {children}
    </Text>
  );
}

export function Body({ children, style, numberOfLines, selectable }: TextProps) {
  const t = useTheme();
  return (
    <Text selectable={selectable} numberOfLines={numberOfLines} style={[type.body, { color: t.text }, style]}>
      {children}
    </Text>
  );
}

export function Muted({ children, style, numberOfLines, selectable }: TextProps) {
  const t = useTheme();
  return (
    <Text selectable={selectable} numberOfLines={numberOfLines} style={[type.subhead, { color: t.textMuted }, style]}>
      {children}
    </Text>
  );
}

export function Mono({ children, style, numberOfLines, selectable = true }: TextProps) {
  const t = useTheme();
  return (
    <Text selectable={selectable} numberOfLines={numberOfLines} style={[{ color: t.text, fontFamily: t.mono, fontSize: 12, lineHeight: 18 }, style]}>
      {children}
    </Text>
  );
}

/** Section heading: a readable title rather than tiny uppercase labels. */
export function SectionLabel({ children, right }: { children: ReactNode; right?: ReactNode }) {
  const t = useTheme();
  return (
    <View style={styles.sectionLabel}>
      <Text style={{ color: t.text, flexShrink: 1, fontSize: 17, fontWeight: '600', letterSpacing: -0.3 }}>{children}</Text>
      {right}
    </View>
  );
}

// ---------- Layout ----------

/**
 * Page heading: optional small eyebrow, a strong first line and a muted second
 * line ("Spending / this week" style), plus an optional description.
 */
export function PageHeader({ title, titleMuted, subtitle, eyebrow, right }: { title: string; titleMuted?: string; subtitle?: string; eyebrow?: string; right?: ReactNode }) {
  const t = useTheme();
  return (
    <View style={styles.pageHeader}>
      <View style={{ flex: 1 }}>
        {!!eyebrow && <Text style={{ color: t.textMuted, fontSize: 14, marginBottom: 6 }}>{eyebrow}</Text>}
        <Display>{title}</Display>
        {!!titleMuted && <Display style={{ color: t.textMuted }}>{titleMuted}</Display>}
        {!!subtitle && <Muted style={{ marginTop: 10, fontSize: 15, lineHeight: 21 }}>{subtitle}</Muted>}
      </View>
      {right}
    </View>
  );
}

export function Screen({
  children,
  refreshing,
  onRefresh,
  scroll = true,
  padded = true,
  contentStyle,
  title,
  titleMuted,
  subtitle,
  eyebrow,
  headerRight,
}: {
  children: ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
  scroll?: boolean;
  padded?: boolean;
  contentStyle?: StyleProp<ViewStyle>;
  /** Renders a large page title at the top of the content. */
  title?: string;
  /** Muted second line of the title. */
  titleMuted?: string;
  subtitle?: string;
  eyebrow?: string;
  headerRight?: ReactNode;
}) {
  const t = useTheme();
  const header = title ? <PageHeader title={title} titleMuted={titleMuted} subtitle={subtitle} eyebrow={eyebrow} right={headerRight} /> : null;
  if (!scroll)
    return (
      <View style={[{ flex: 1, backgroundColor: t.bg }, padded && { padding: spacing.lg }, contentStyle]}>
        {header}
        {children}
      </View>
    );
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={[padded && { padding: spacing.lg, paddingBottom: 64 }, contentStyle]}
      keyboardShouldPersistTaps="handled"
      refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={t.primary} colors={[t.primary]} progressBackgroundColor={t.surface} /> : undefined}
    >
      {header}
      {children}
    </ScrollView>
  );
}

export function Card({
  children,
  style,
  onPress,
  onLongPress,
  flat,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  onLongPress?: () => void;
  /** Bordered instead of elevated. */
  flat?: boolean;
}) {
  const t = useTheme();
  const base = [styles.card, { backgroundColor: t.surface }, t.dark ? { borderWidth: 1, borderColor: t.border } : flat ? null : t.shadowSoft, style];
  if (!onPress && !onLongPress) return <View style={base}>{children}</View>;
  return (
    <Pressable onPress={onPress} onLongPress={onLongPress} style={({ pressed }) => [base, pressed && { transform: [{ scale: 0.985 }], opacity: 0.96 }]}>
      {children}
    </Pressable>
  );
}

export function Row({ children, style, gap = spacing.sm }: { children: ReactNode; style?: StyleProp<ViewStyle>; gap?: number }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap }, style]}>{children}</View>;
}

export function Spacer({ size = spacing.md }: { size?: number }) {
  return <View style={{ height: size }} />;
}

export function Divider({ inset = 0 }: { inset?: number }) {
  const t = useTheme();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.border, marginLeft: inset }} />;
}

// ---------- Controls ----------

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'dark' | 'accent';

export function Button({
  title,
  onPress,
  icon,
  variant = 'primary',
  loading,
  disabled,
  style,
  small,
}: {
  title: string;
  onPress?: () => void;
  icon?: IconName;
  variant?: ButtonVariant;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  small?: boolean;
}) {
  const t = useTheme();
  const c = buttonColors(t, variant);
  const ghost = variant === 'ghost';
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled || loading}
      onPress={() => {
        haptic();
        onPress?.();
      }}
      style={({ pressed }) => [
        styles.button,
        small && styles.buttonSmall,
        ghost && styles.buttonGhost,
        { backgroundColor: pressed && c.pressed ? c.pressed : c.bg, borderColor: c.border },
        c.raised && !t.dark && t.shadowSoft,
        disabled && { opacity: 0.4 },
        pressed && !c.pressed && { opacity: 0.7 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={c.fg} size="small" />
      ) : (
        <>
          {icon && <Ionicons name={icon} size={small ? 16 : 18} color={c.fg} />}
          <Text
            style={{
              color: c.fg,
              fontWeight: '600',
              fontSize: small ? 14 : 16,
              textDecorationLine: 'none',
            }}
          >
            {title}
          </Text>
        </>
      )}
    </Pressable>
  );
}

function buttonColors(t: Theme, v: ButtonVariant): { bg: string; fg: string; border: string; pressed?: string; raised?: boolean } {
  switch (v) {
    case 'primary':
    case 'dark':
      return { bg: t.ink, fg: t.inkText, border: t.ink };
    case 'accent':
      return { bg: t.primary, fg: t.primaryText, border: t.primary, pressed: t.primaryPressed };
    case 'danger':
      return { bg: t.surface, fg: t.danger, border: t.surface, raised: true };
    case 'secondary':
      return { bg: t.surface, fg: t.text, border: t.surface, raised: true };
    case 'ghost':
      return { bg: 'transparent', fg: t.textMuted, border: 'transparent' };
  }
}

export function IconButton({
  icon,
  onPress,
  color,
  size = 22,
  disabled,
  accessibilityLabel,
  filled,
}: {
  icon: IconName;
  onPress?: () => void;
  color?: string;
  size?: number;
  disabled?: boolean;
  accessibilityLabel?: string;
  /** Round button with a subtle background (Airbnb-style header buttons). */
  filled?: boolean;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? icon}
      hitSlop={8}
      disabled={disabled}
      onPress={() => {
        haptic();
        onPress?.();
      }}
      style={({ pressed }) => [
        { padding: filled ? 9 : 6, borderRadius: radius.pill, opacity: disabled ? 0.4 : 1 },
        filled && { backgroundColor: t.surface, ...t.shadowSoft },
        pressed && { backgroundColor: t.surfaceAlt },
      ]}
    >
      <Ionicons name={icon} size={size} color={color ?? t.text} />
    </Pressable>
  );
}

export function Field({ label, hint, style, ...props }: TextInputProps & { label?: string; hint?: string; style?: StyleProp<TextStyle> }) {
  const t = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ marginBottom: spacing.lg }}>
      {label && <Text style={{ color: t.textMuted, fontSize: 13, marginBottom: 8, fontWeight: '500', marginLeft: 4 }}>{label}</Text>}
      <TextInput
        placeholderTextColor={t.textFaint}
        autoCapitalize="none"
        autoCorrect={false}
        {...props}
        onFocus={(e) => {
          setFocused(true);
          props.onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          props.onBlur?.(e);
        }}
        style={[
          styles.input,
          { backgroundColor: t.surface, borderColor: focused ? t.ink : t.surface, borderWidth: 1.5, color: t.text, fontFamily: FONT.regular },
          !focused && !t.dark && t.shadowSoft,
          props.multiline && { minHeight: 110, textAlignVertical: 'top', fontFamily: t.mono, fontSize: 13, paddingTop: 14 },
          style,
        ]}
      />
      {hint && <Text style={{ color: t.textMuted, fontSize: 13, marginTop: 6, lineHeight: 18 }}>{hint}</Text>}
    </View>
  );
}

export function SearchBar({ value, onChangeText, placeholder = 'Search' }: { value: string; onChangeText: (s: string) => void; placeholder?: string }) {
  const t = useTheme();
  return (
    <View style={[styles.search, { backgroundColor: t.surface, borderColor: t.dark ? t.border : t.surface }, !t.dark && t.shadowSoft]}>
      <Ionicons name="search" size={18} color={t.text} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={t.textMuted}
        autoCapitalize="none"
        autoCorrect={false}
        style={{ flex: 1, color: t.text, paddingVertical: 12, fontSize: 15, fontFamily: FONT.medium }}
      />
      {!!value && <IconButton icon="close-circle" size={18} color={t.textFaint} onPress={() => onChangeText('')} />}
    </View>
  );
}

/** Pill chips (single select). Scrolls horizontally when there are many. */
export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  const t = useTheme();
  if (options.length <= 4 && options.every((o) => o.label.length <= 16)) {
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
              style={[{ flex: 1, alignItems: 'center', paddingVertical: 10, paddingHorizontal: 6, borderRadius: radius.pill }, active && { backgroundColor: t.ink }]}
            >
              <Text numberOfLines={1} style={{ color: active ? t.inkText : t.textMuted, fontSize: 14, fontWeight: active ? '600' : '500' }}>
                {o.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    );
  }
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} style={{ flexGrow: 0 }}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => {
              haptic();
              onChange(o.value);
            }}
            style={({ pressed }) => [
              styles.chip,
              { borderColor: active ? t.ink : t.surfaceAlt, backgroundColor: active ? t.ink : t.surfaceAlt },
              pressed && !active && { borderColor: t.ink },
            ]}
          >
            <Text style={{ color: active ? t.inkText : t.text, fontWeight: active ? '600' : '500', fontSize: 14 }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function ListItem({
  title,
  subtitle,
  icon,
  iconColor,
  right,
  onPress,
  onLongPress,
  chevron,
  titleStyle,
}: {
  title: string;
  subtitle?: string;
  icon?: IconName;
  iconColor?: string;
  right?: ReactNode;
  onPress?: () => void;
  onLongPress?: () => void;
  chevron?: boolean;
  titleStyle?: StyleProp<TextStyle>;
}) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      disabled={!onPress && !onLongPress}
      style={({ pressed }) => [styles.listItem, pressed && { backgroundColor: t.surfaceAlt }]}
    >
      {icon && (
        <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: t.bg, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={icon} size={19} color={iconColor ?? t.text} />
        </View>
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={[{ color: t.text, fontSize: 15, lineHeight: 21, fontWeight: '500' }, titleStyle]}>
          {title}
        </Text>
        {!!subtitle && (
          <Text numberOfLines={3} style={{ color: t.textMuted, fontSize: 13, lineHeight: 18, marginTop: 2 }}>
            {subtitle}
          </Text>
        )}
      </View>
      {right}
      {chevron && <Ionicons name="arrow-forward" size={17} color={t.textMuted} />}
    </Pressable>
  );
}

export function SwitchRow({ title, subtitle, value, onValueChange, disabled }: { title: string; subtitle?: string; value: boolean; onValueChange: (v: boolean) => void; disabled?: boolean }) {
  const t = useTheme();
  return (
    <ListItem
      title={title}
      subtitle={subtitle}
      right={
        <Switch
          value={value}
          disabled={disabled}
          onValueChange={onValueChange}
          trackColor={{ true: t.primary, false: t.surfaceAlt }}
          thumbColor={t.primaryText}
          ios_backgroundColor={t.surfaceAlt}
        />
      }
    />
  );
}

export function Badge({ label, color, solid }: { label: string; color?: string; solid?: boolean }) {
  const t = useTheme();
  const c = color ?? t.textMuted;
  return (
    <View style={[styles.badge, { backgroundColor: solid ? c : c + '1A' }]}>
      <Text style={{ color: solid ? '#fff' : c, fontSize: 11, fontWeight: '600', letterSpacing: 0.3 }}>{label}</Text>
    </View>
  );
}

export function StatusDot({ color, size = 8 }: { color: string; size?: number }) {
  return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />;
}

// ---------- States ----------

export function Loading({ label }: { label?: string }) {
  const t = useTheme();
  return (
    <View style={styles.center}>
      <ActivityIndicator color={t.primary} />
      {label && <Muted style={{ marginTop: 10 }}>{label}</Muted>}
    </View>
  );
}

export function EmptyState({ icon = 'file-tray-outline', title, message, action }: { icon?: IconName; title: string; message?: string; action?: ReactNode }) {
  const t = useTheme();
  return (
    <View style={[styles.center, { paddingVertical: 56 }]}>
      <View style={[styles.emptyIcon, { backgroundColor: t.surface }, !t.dark && t.shadowSoft]}>
        <Ionicons name={icon} size={34} color={t.text} />
      </View>
      <Title style={{ marginTop: 20, textAlign: 'center' }}>{title}</Title>
      {message && <Muted style={{ marginTop: 8, textAlign: 'center', maxWidth: 340, fontSize: 15, lineHeight: 22 }}>{message}</Muted>}
      {action && <View style={{ marginTop: 24 }}>{action}</View>}
    </View>
  );
}

export function ErrorBanner({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const t = useTheme();
  if (!error) return null;
  const msg = error instanceof Error ? error.message : String(error);
  return (
    <View style={[styles.banner, { backgroundColor: t.danger + '12', borderColor: t.danger + '40' }]}>
      <Ionicons name="alert-circle" size={20} color={t.danger} />
      <Text selectable style={{ color: t.text, flex: 1, fontSize: 14, lineHeight: 20 }}>
        {msg}
      </Text>
      {onRetry && <Button small variant="secondary" title="Retry" onPress={onRetry} />}
    </View>
  );
}

export function InfoBanner({ children, color, icon = 'information-circle' }: { children: ReactNode; color?: string; icon?: IconName }) {
  const t = useTheme();
  const c = color ?? t.text;
  return (
    <View style={[styles.banner, { backgroundColor: color ? c + '14' : t.surface, borderColor: color ? c + '30' : t.surface }]}>
      <Ionicons name={icon} size={20} color={c} />
      <Text style={{ color: t.text, flex: 1, fontSize: 14, lineHeight: 20 }}>{children}</Text>
    </View>
  );
}

export function OutputBox({ text, maxHeight, style }: { text: string; maxHeight?: number; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.output, { backgroundColor: '#131314' }, maxHeight ? { maxHeight } : null, style]}>
      <ScrollView nestedScrollEnabled>
        <ScrollView horizontal nestedScrollEnabled>
          <Mono style={{ color: '#EAE9E5' }}>{text || ' '}</Mono>
        </ScrollView>
      </ScrollView>
    </View>
  );
}

export function KeyValue({ label, value, mono }: { label: string; value: ReactNode; mono?: boolean }) {
  const t = useTheme();
  return (
    <View style={styles.kv}>
      <Text style={{ color: t.textMuted, fontSize: 14, flexShrink: 0 }}>{label}</Text>
      <Text
        selectable
        numberOfLines={2}
        style={{ color: t.text, fontSize: 14, flex: 1, textAlign: 'right', fontWeight: '500', ...(mono ? { fontFamily: t.mono, fontSize: 13 } : {}) }}
      >
        {value}
      </Text>
    </View>
  );
}

/** Grouped rows in a bordered, rounded container with hairline dividers. */
export function ListCard({ children }: { children: ReactNode }) {
  const t = useTheme();
  const items = React.Children.toArray(children).filter(Boolean);
  return (
    <View style={[styles.listCard, { backgroundColor: t.surface, borderColor: t.dark ? t.border : t.surface }, !t.dark && t.shadowSoft]}>
      {items.map((child, i) => (
        <React.Fragment key={i}>
          {i > 0 && <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.border, marginHorizontal: spacing.lg }} />}
          {child}
        </React.Fragment>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  pageHeader: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.md, marginBottom: spacing.xl, marginTop: spacing.xs },
  sectionLabel: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: spacing.xl, marginBottom: spacing.md },
  card: { borderRadius: radius.lg, padding: spacing.lg },
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 24, minHeight: 52, borderRadius: radius.pill, borderWidth: 1 },
  buttonSmall: { paddingHorizontal: 16, minHeight: 38, borderRadius: radius.pill },
  buttonGhost: { paddingHorizontal: 4 },
  input: { borderRadius: radius.md, paddingHorizontal: 18, paddingVertical: 15, fontSize: 16 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.pill, paddingHorizontal: 18 },
  chip: { paddingHorizontal: 16, paddingVertical: 9, borderRadius: radius.pill, borderWidth: 1 },
  listItem: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingVertical: 16, paddingHorizontal: spacing.lg },
  listCard: { borderRadius: radius.lg, borderWidth: 1 },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill, alignSelf: 'flex-start' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  emptyIcon: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center' },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: spacing.md + 4, borderRadius: radius.md + 4, borderWidth: 1, marginBottom: spacing.md },
  output: { borderRadius: radius.md + 4, padding: spacing.md + 4 },
  kv: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.lg, paddingVertical: 7 },
});
