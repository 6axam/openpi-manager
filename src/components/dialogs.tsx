import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { create } from 'zustand';

import { radius, spacing, useTheme } from '../theme';
import { Button, IconName } from './ui';

/**
 * Cross-platform imperative dialogs. React Native's Alert.prompt is iOS-only and
 * Alert does nothing on web, so we render our own.
 */

interface ConfirmOptions {
  title: string;
  message?: string;
  confirmText?: string;
  destructive?: boolean;
}

interface PromptOptions {
  title: string;
  message?: string;
  defaultValue?: string;
  placeholder?: string;
  secure?: boolean;
  confirmText?: string;
  keyboardType?: 'default' | 'numeric';
}

export interface SheetAction {
  label: string;
  icon?: IconName;
  destructive?: boolean;
  onPress: () => void;
}

type Dialog =
  | { kind: 'confirm'; opts: ConfirmOptions; resolve: (v: boolean) => void }
  | { kind: 'prompt'; opts: PromptOptions; resolve: (v: string | null) => void }
  | { kind: 'sheet'; title?: string; actions: SheetAction[] };

interface Toast {
  id: number;
  message: string;
  kind: 'info' | 'success' | 'error';
}

interface DialogState {
  dialog: Dialog | null;
  toasts: Toast[];
}

const useDialogStore = create<DialogState>(() => ({ dialog: null, toasts: [] }));

// Dialogs requested while another is open wait their turn instead of replacing it.
const queue: Dialog[] = [];
function show(d: Dialog) {
  if (useDialogStore.getState().dialog) queue.push(d);
  else useDialogStore.setState({ dialog: d });
}

export function confirm(opts: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => show({ kind: 'confirm', opts, resolve }));
}

export function prompt(opts: PromptOptions): Promise<string | null> {
  return new Promise((resolve) => show({ kind: 'prompt', opts, resolve }));
}

export function actionSheet(actions: SheetAction[], title?: string) {
  show({ kind: 'sheet', title, actions });
}

let toastId = 0;
export function toast(message: string, kind: Toast['kind'] = 'info') {
  const id = ++toastId;
  useDialogStore.setState((s) => ({ toasts: [...s.toasts.slice(-2), { id, message, kind }] }));
  setTimeout(() => useDialogStore.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), kind === 'error' ? 5000 : 2800);
}

export function toastError(e: unknown) {
  toast(e instanceof Error ? e.message : String(e), 'error');
}

const close = () => {
  useDialogStore.setState({ dialog: null });
  const next = queue.shift();
  if (next) setTimeout(() => useDialogStore.setState({ dialog: next }), 300);
};

export function DialogHost() {
  const dialog = useDialogStore((s) => s.dialog);
  const toasts = useDialogStore((s) => s.toasts);
  const t = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <>
      <Modal visible={!!dialog} transparent animationType="fade" onRequestClose={() => dismiss(dialog)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
          <Pressable style={[styles.backdrop, dialog?.kind === 'sheet' && { justifyContent: 'flex-end' }]} onPress={() => dismiss(dialog)}>
            <Pressable
              onPress={(e) => e.stopPropagation()}
              style={[
                dialog?.kind === 'sheet' ? styles.sheet : styles.dialog,
                { backgroundColor: t.surface, borderColor: t.border },
                dialog?.kind === 'sheet' && { paddingBottom: insets.bottom + spacing.md },
              ]}
            >
              {dialog?.kind === 'confirm' && <ConfirmBody d={dialog} />}
              {dialog?.kind === 'prompt' && <PromptBody d={dialog} />}
              {dialog?.kind === 'sheet' && <SheetBody d={dialog} />}
            </Pressable>
          </Pressable>
        </KeyboardAvoidingView>
      </Modal>
      <View pointerEvents="none" style={[styles.toastWrap, { bottom: insets.bottom + 24 }]}>
        {toasts.map((x) => (
          <View
            key={x.id}
            style={[styles.toast, { backgroundColor: x.kind === 'error' ? t.danger : x.kind === 'success' ? t.success : t.dark ? '#2A2F38' : '#11151C' }]}
          >
            <Ionicons name={x.kind === 'error' ? 'alert-circle' : x.kind === 'success' ? 'checkmark-circle' : 'information-circle'} size={18} color="#fff" />
            <Text style={{ color: '#fff', flexShrink: 1, fontSize: 14 }}>{x.message}</Text>
          </View>
        ))}
      </View>
    </>
  );
}

function dismiss(d: Dialog | null) {
  if (!d) return;
  if (d.kind === 'confirm') d.resolve(false);
  if (d.kind === 'prompt') d.resolve(null);
  close();
}

function ConfirmBody({ d }: { d: Extract<Dialog, { kind: 'confirm' }> }) {
  const t = useTheme();
  return (
    <View>
      <Text style={[styles.title, { color: t.text }]}>{d.opts.title}</Text>
      {d.opts.message && <Text style={{ color: t.textMuted, fontSize: 14, marginTop: 8, lineHeight: 20 }}>{d.opts.message}</Text>}
      <View style={styles.actions}>
        <Button variant="secondary" title="Cancel" onPress={() => dismiss(d)} style={{ flex: 1 }} />
        <Button
          variant={d.opts.destructive ? 'danger' : 'primary'}
          title={d.opts.confirmText ?? 'OK'}
          style={{ flex: 1 }}
          onPress={() => {
            d.resolve(true);
            close();
          }}
        />
      </View>
    </View>
  );
}

function PromptBody({ d }: { d: Extract<Dialog, { kind: 'prompt' }> }) {
  const t = useTheme();
  const [value, setValue] = useState(d.opts.defaultValue ?? '');
  useEffect(() => setValue(d.opts.defaultValue ?? ''), [d]);
  const submit = () => {
    d.resolve(value);
    close();
  };
  return (
    <View>
      <Text style={[styles.title, { color: t.text }]}>{d.opts.title}</Text>
      {d.opts.message && <Text style={{ color: t.textMuted, fontSize: 14, marginTop: 8 }}>{d.opts.message}</Text>}
      <TextInput
        autoFocus
        value={value}
        onChangeText={setValue}
        placeholder={d.opts.placeholder}
        placeholderTextColor={t.textFaint}
        secureTextEntry={d.opts.secure}
        keyboardType={d.opts.keyboardType}
        autoCapitalize="none"
        autoCorrect={false}
        onSubmitEditing={submit}
        selectTextOnFocus
        style={{ borderWidth: 1, borderColor: t.border, borderRadius: radius.md, padding: 12, marginTop: 16, color: t.text, backgroundColor: t.bg, fontSize: 15 }}
      />
      <View style={styles.actions}>
        <Button variant="secondary" title="Cancel" onPress={() => dismiss(d)} style={{ flex: 1 }} />
        <Button title={d.opts.confirmText ?? 'OK'} onPress={submit} style={{ flex: 1 }} />
      </View>
    </View>
  );
}

function SheetBody({ d }: { d: Extract<Dialog, { kind: 'sheet' }> }) {
  const t = useTheme();
  return (
    <View>
      <View style={[styles.grabber, { backgroundColor: t.border }]} />
      {d.title && (
        <Text numberOfLines={1} style={{ color: t.textMuted, fontSize: 13, fontWeight: '600', textAlign: 'center', marginBottom: 8, paddingHorizontal: 16 }}>
          {d.title}
        </Text>
      )}
      {d.actions.map((a) => (
        <Pressable
          key={a.label}
          onPress={() => {
            close();
            // Let the modal close before the action opens another dialog.
            setTimeout(a.onPress, 250);
          }}
          style={({ pressed }) => [styles.sheetItem, pressed && { backgroundColor: t.surfaceAlt }]}
        >
          {a.icon && <Ionicons name={a.icon} size={20} color={a.destructive ? t.danger : t.text} />}
          <Text style={{ color: a.destructive ? t.danger : t.text, fontSize: 16 }}>{a.label}</Text>
        </Pressable>
      ))}
      <Pressable onPress={close} style={({ pressed }) => [styles.sheetItem, { justifyContent: 'center' }, pressed && { backgroundColor: t.surfaceAlt }]}>
        <Text style={{ color: t.textMuted, fontSize: 16, fontWeight: '600' }}>Cancel</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: '#0009', justifyContent: 'center', padding: spacing.lg },
  dialog: { borderRadius: radius.lg, padding: spacing.xl, borderWidth: StyleSheet.hairlineWidth, maxWidth: 440, width: '100%', alignSelf: 'center' },
  sheet: { borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingTop: 8, borderWidth: StyleSheet.hairlineWidth, marginHorizontal: -spacing.lg, marginBottom: -spacing.lg },
  title: { fontSize: 18, fontWeight: '700' },
  actions: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.xl },
  grabber: { width: 40, height: 4, borderRadius: 2, alignSelf: 'center', marginBottom: 12 },
  sheetItem: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 15, paddingHorizontal: spacing.xl },
  toastWrap: { position: 'absolute', left: 16, right: 16, alignItems: 'center', gap: 8 },
  toast: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 12, borderRadius: radius.md, maxWidth: 480 },
});
