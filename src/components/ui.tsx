import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React, { ReactNode } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleProp,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TextInputProps,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';

import { radius, spacing, Theme, useTheme } from '../theme';

export type IconName = keyof typeof Ionicons.glyphMap;

export function haptic() {
  if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {});
}

// ---------- Typography ----------

type TextProps = { children?: ReactNode; style?: StyleProp<TextStyle>; numberOfLines?: number; selectable?: boolean };

export function Title({ children, style }: TextProps) {
  const t = useTheme();
  return <Text style={[{ color: t.text, fontSize: 22, fontWeight: '700' }, style]}>{children}</Text>;
}

export function H2({ children, style }: TextProps) {
  const t = useTheme();
  return <Text style={[{ color: t.text, fontSize: 17, fontWeight: '600' }, style]}>{children}</Text>;
}

export function Body({ children, style, numberOfLines, selectable }: TextProps) {
  const t = useTheme();
  return (
    <Text selectable={selectable} numberOfLines={numberOfLines} style={[{ color: t.text, fontSize: 15 }, style]}>
      {children}
    </Text>
  );
}

export function Muted({ children, style, numberOfLines, selectable }: TextProps) {
  const t = useTheme();
  return (
    <Text selectable={selectable} numberOfLines={numberOfLines} style={[{ color: t.textMuted, fontSize: 13 }, style]}>
      {children}
    </Text>
  );
}

export function Mono({ children, style, numberOfLines, selectable = true }: TextProps) {
  const t = useTheme();
  return (
    <Text
      selectable={selectable}
      numberOfLines={numberOfLines}
      style={[{ color: t.text, fontFamily: t.mono, fontSize: 12, lineHeight: 17 }, style]}
    >
      {children}
    </Text>
  );
}

export function SectionLabel({ children, right }: { children: ReactNode; right?: ReactNode }) {
  const t = useTheme();
  return (
    <View style={styles.sectionLabel}>
      <Text style={{ color: t.textMuted, fontSize: 12, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase' }}>
        {children}
      </Text>
      {right}
    </View>
  );
}

// ---------- Layout ----------

export function Screen({
  children,
  refreshing,
  onRefresh,
  scroll = true,
  padded = true,
  contentStyle,
}: {
  children: ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
  scroll?: boolean;
  padded?: boolean;
  contentStyle?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  if (!scroll) return <View style={[{ flex: 1, backgroundColor: t.bg }, padded && { padding: spacing.lg }, contentStyle]}>{children}</View>;
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={[padded && { padding: spacing.lg, paddingBottom: 48 }, contentStyle]}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={t.primary} colors={[t.primary]} /> : undefined
      }
    >
      {children}
    </ScrollView>
  );
}

export function Card({ children, style, onPress, onLongPress }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; onLongPress?: () => void }) {
  const t = useTheme();
  const base = [styles.card, { backgroundColor: t.surface, borderColor: t.border }, style];
  if (!onPress && !onLongPress) return <View style={base}>{children}</View>;
  return (
    <Pressable onPress={onPress} onLongPress={onLongPress} style={({ pressed }) => [base, pressed && { opacity: 0.75 }]}>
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

export function Divider() {
  const t = useTheme();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.border }} />;
}

// ---------- Controls ----------

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';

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
  const colors = buttonColors(t, variant);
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
        { backgroundColor: colors.bg, borderColor: colors.border },
        (pressed || disabled) && { opacity: disabled ? 0.45 : 0.8 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={colors.fg} size="small" />
      ) : (
        <>
          {icon && <Ionicons name={icon} size={small ? 15 : 18} color={colors.fg} />}
          <Text style={{ color: colors.fg, fontWeight: '600', fontSize: small ? 13 : 15 }}>{title}</Text>
        </>
      )}
    </Pressable>
  );
}

function buttonColors(t: Theme, v: ButtonVariant) {
  switch (v) {
    case 'primary':
      return { bg: t.primary, fg: t.primaryText, border: t.primary };
    case 'danger':
      return { bg: t.danger, fg: '#fff', border: t.danger };
    case 'secondary':
      return { bg: t.surfaceAlt, fg: t.text, border: t.border };
    case 'ghost':
      return { bg: 'transparent', fg: t.primary, border: 'transparent' };
  }
}

export function IconButton({
  icon,
  onPress,
  color,
  size = 22,
  disabled,
  accessibilityLabel,
}: {
  icon: IconName;
  onPress?: () => void;
  color?: string;
  size?: number;
  disabled?: boolean;
  accessibilityLabel?: string;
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
      style={({ pressed }) => [{ padding: 6, opacity: disabled ? 0.4 : pressed ? 0.6 : 1 }]}
    >
      <Ionicons name={icon} size={size} color={color ?? t.text} />
    </Pressable>
  );
}

export function Field({
  label,
  hint,
  style,
  ...props
}: TextInputProps & { label?: string; hint?: string; style?: StyleProp<TextStyle> }) {
  const t = useTheme();
  return (
    <View style={{ marginBottom: spacing.md }}>
      {label && <Text style={{ color: t.textMuted, fontSize: 13, marginBottom: 6, fontWeight: '600' }}>{label}</Text>}
      <TextInput
        placeholderTextColor={t.textFaint}
        autoCapitalize="none"
        autoCorrect={false}
        {...props}
        style={[
          styles.input,
          { backgroundColor: t.surface, borderColor: t.border, color: t.text },
          props.multiline && { minHeight: 90, textAlignVertical: 'top', fontFamily: t.mono, fontSize: 13 },
          style,
        ]}
      />
      {hint && <Text style={{ color: t.textFaint, fontSize: 12, marginTop: 4 }}>{hint}</Text>}
    </View>
  );
}

export function SearchBar({ value, onChangeText, placeholder = 'Search' }: { value: string; onChangeText: (s: string) => void; placeholder?: string }) {
  const t = useTheme();
  return (
    <View style={[styles.search, { backgroundColor: t.surface, borderColor: t.border }]}>
      <Ionicons name="search" size={16} color={t.textFaint} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={t.textFaint}
        autoCapitalize="none"
        autoCorrect={false}
        style={{ flex: 1, color: t.text, paddingVertical: 8, fontSize: 15 }}
      />
      {!!value && <IconButton icon="close-circle" size={16} color={t.textFaint} onPress={() => onChangeText('')} />}
    </View>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  const t = useTheme();
  return (
    <View style={[styles.segmented, { backgroundColor: t.surfaceAlt, borderColor: t.border }]}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => {
              haptic();
              onChange(o.value);
            }}
            style={[styles.segment, active && { backgroundColor: t.surface, borderColor: t.border, borderWidth: StyleSheet.hairlineWidth }]}
          >
            <Text style={{ color: active ? t.text : t.textMuted, fontWeight: active ? '600' : '500', fontSize: 13 }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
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
        <View style={[styles.listIcon, { backgroundColor: (iconColor ?? t.primary) + '22' }]}>
          <Ionicons name={icon} size={18} color={iconColor ?? t.primary} />
        </View>
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={[{ color: t.text, fontSize: 15, fontWeight: '500' }, titleStyle]}>
          {title}
        </Text>
        {!!subtitle && (
          <Text numberOfLines={2} style={{ color: t.textMuted, fontSize: 12, marginTop: 2 }}>
            {subtitle}
          </Text>
        )}
      </View>
      {right}
      {chevron && <Ionicons name="chevron-forward" size={18} color={t.textFaint} />}
    </Pressable>
  );
}

export function SwitchRow({ title, subtitle, value, onValueChange, disabled }: { title: string; subtitle?: string; value: boolean; onValueChange: (v: boolean) => void; disabled?: boolean }) {
  const t = useTheme();
  return (
    <ListItem
      title={title}
      subtitle={subtitle}
      right={<Switch value={value} disabled={disabled} onValueChange={onValueChange} trackColor={{ true: t.primary, false: t.border }} thumbColor="#fff" />}
    />
  );
}

export function Badge({ label, color, solid }: { label: string; color?: string; solid?: boolean }) {
  const t = useTheme();
  const c = color ?? t.textMuted;
  return (
    <View style={[styles.badge, { backgroundColor: solid ? c : c + '22' }]}>
      <Text style={{ color: solid ? '#fff' : c, fontSize: 11, fontWeight: '700' }}>{label}</Text>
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
      {label && <Muted style={{ marginTop: 8 }}>{label}</Muted>}
    </View>
  );
}

export function EmptyState({ icon = 'file-tray-outline', title, message, action }: { icon?: IconName; title: string; message?: string; action?: ReactNode }) {
  const t = useTheme();
  return (
    <View style={[styles.center, { paddingVertical: 48 }]}>
      <Ionicons name={icon} size={44} color={t.textFaint} />
      <H2 style={{ marginTop: 12, textAlign: 'center' }}>{title}</H2>
      {message && <Muted style={{ marginTop: 6, textAlign: 'center', maxWidth: 320 }}>{message}</Muted>}
      {action && <View style={{ marginTop: 16 }}>{action}</View>}
    </View>
  );
}

export function ErrorBanner({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const t = useTheme();
  if (!error) return null;
  const msg = error instanceof Error ? error.message : String(error);
  return (
    <View style={[styles.banner, { backgroundColor: t.danger + '18', borderColor: t.danger + '55' }]}>
      <Ionicons name="alert-circle" size={18} color={t.danger} />
      <Text selectable style={{ color: t.text, flex: 1, fontSize: 13 }}>
        {msg}
      </Text>
      {onRetry && <Button small variant="secondary" title="Retry" onPress={onRetry} />}
    </View>
  );
}

export function InfoBanner({ children, color, icon = 'information-circle' }: { children: ReactNode; color?: string; icon?: IconName }) {
  const t = useTheme();
  const c = color ?? t.info;
  return (
    <View style={[styles.banner, { backgroundColor: c + '18', borderColor: c + '55' }]}>
      <Ionicons name={icon} size={18} color={c} />
      <Text style={{ color: t.text, flex: 1, fontSize: 13 }}>{children}</Text>
    </View>
  );
}

export function OutputBox({ text, maxHeight, style }: { text: string; maxHeight?: number; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return (
    <View style={[styles.output, { backgroundColor: t.dark ? '#07090C' : '#11151C', borderColor: t.border }, maxHeight ? { maxHeight } : null, style]}>
      <ScrollView nestedScrollEnabled>
        <ScrollView horizontal nestedScrollEnabled>
          <Mono style={{ color: '#D6DEE8' }}>{text || ' '}</Mono>
        </ScrollView>
      </ScrollView>
    </View>
  );
}

export function KeyValue({ label, value, mono }: { label: string; value: ReactNode; mono?: boolean }) {
  const t = useTheme();
  return (
    <View style={styles.kv}>
      <Text style={{ color: t.textMuted, fontSize: 13, flexShrink: 0 }}>{label}</Text>
      <Text selectable numberOfLines={2} style={{ color: t.text, fontSize: 13, flex: 1, textAlign: 'right', fontFamily: mono ? t.mono : undefined }}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  sectionLabel: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: spacing.lg, marginBottom: spacing.sm, paddingHorizontal: 2 },
  card: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, padding: spacing.lg, overflow: 'hidden' },
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 18, paddingVertical: 12, borderRadius: radius.md, borderWidth: 1 },
  buttonSmall: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.sm },
  input: { borderWidth: 1, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 11, fontSize: 15 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: 12 },
  segmented: { flexDirection: 'row', borderRadius: radius.md, padding: 3, borderWidth: StyleSheet.hairlineWidth },
  segment: { flex: 1, alignItems: 'center', paddingVertical: 7, borderRadius: radius.sm },
  listItem: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: spacing.lg },
  listIcon: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill, alignSelf: 'flex-start' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: spacing.md, borderRadius: radius.md, borderWidth: 1, marginBottom: spacing.md },
  output: { borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, padding: spacing.md },
  kv: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.lg, paddingVertical: 6 },
});

/** A card that groups ListItems with dividers and no inner padding. */
export function ListCard({ children }: { children: ReactNode }) {
  const t = useTheme();
  const items = React.Children.toArray(children).filter(Boolean);
  return (
    <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border, padding: 0 }]}>
      {items.map((child, i) => (
        <React.Fragment key={i}>
          {i > 0 && <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.border, marginLeft: spacing.lg }} />}
          {child}
        </React.Fragment>
      ))}
    </View>
  );
}
