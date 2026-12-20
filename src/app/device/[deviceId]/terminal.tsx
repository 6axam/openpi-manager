import * as Clipboard from 'expo-clipboard';
import { Stack, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { Text } from '../../../components/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, WebViewMessageEvent } from 'react-native-webview';

import { actionSheet, toastError } from '../../../components/dialogs';
import { Button, EmptyState, IconButton, Row } from '../../../components/ui';
import { haptic } from '../../../components/ui';
import { useCurrentDevice, withConnection } from '../../../lib/hooks';
import { TERMINAL_HTML } from '../../../lib/terminal/terminalHtml.generated';
import type { ShellSession } from '../../../lib/ssh/transport';
import { useAppStore } from '../../../lib/store/appStore';
import { darkTheme, radius } from '../../../theme';

const BG = '#101011';

type Key = { label: string; seq?: string; mod?: 'ctrl' | 'alt' };
const KEYS: Key[] = [
  { label: 'Esc', seq: '\x1b' },
  { label: 'Tab', seq: '\t' },
  { label: 'Ctrl', mod: 'ctrl' },
  { label: 'Alt', mod: 'alt' },
  { label: '↑', seq: '\x1b[A' },
  { label: '↓', seq: '\x1b[B' },
  { label: '←', seq: '\x1b[D' },
  { label: '→', seq: '\x1b[C' },
  { label: '|', seq: '|' },
  { label: '~', seq: '~' },
  { label: '/', seq: '/' },
  { label: '-', seq: '-' },
  { label: 'Home', seq: '\x1b[H' },
  { label: 'End', seq: '\x1b[F' },
  { label: 'PgUp', seq: '\x1b[5~' },
  { label: 'PgDn', seq: '\x1b[6~' },
];

function applyCtrl(data: string): string {
  if (data.length !== 1) return data;
  const c = data.toUpperCase().charCodeAt(0);
  if (c >= 64 && c <= 95) return String.fromCharCode(c - 64); // @A-Z[\]^_
  if (data === ' ') return '\x00';
  if (data === '?') return '\x7f';
  return data;
}

export default function TerminalScreen() {
  const { device } = useCurrentDevice();
  const { cmd: initialCommand } = useLocalSearchParams<{ cmd?: string }>();
  const initialSent = useRef(false);
  const insets = useSafeAreaInsets();
  const fontSize = useAppStore((s) => s.settings.terminalFontSize);
  const updateSettings = useAppStore((s) => s.updateSettings);
  // Select the stable array and derive in useMemo: returning a new array from a
  // zustand selector re-renders forever ("Maximum update depth exceeded").
  const allSnippets = useAppStore((s) => s.snippets);
  const snippets = useMemo(() => allSnippets.filter((x) => x.deviceId === null || x.deviceId === device?.id), [allSnippets, device?.id]);

  const web = useRef<React.ComponentRef<typeof WebView>>(null);
  const shell = useRef<ShellSession | null>(null);
  const size = useRef({ cols: 80, rows: 24 });
  const pending = useRef('');
  const flushTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [state, setState] = useState<'connecting' | 'open' | 'closed'>('connecting');
  const [ready, setReady] = useState(false);
  const [mods, setMods] = useState<{ ctrl: boolean; alt: boolean }>({ ctrl: false, alt: false });
  const modsRef = useRef(mods);
  modsRef.current = mods;

  // Batch output: one bridge call per frame instead of per chunk.
  const writeToTerm = useCallback((chunk: string) => {
    pending.current += chunk;
    if (flushTimer.current) return;
    flushTimer.current = setTimeout(() => {
      const data = pending.current;
      pending.current = '';
      flushTimer.current = null;
      web.current?.injectJavaScript(`window.termWrite(${JSON.stringify(data)}); true;`);
    }, 16);
  }, []);

  const send = useCallback((data: string) => {
    shell.current?.write(data).catch(() => setState('closed'));
  }, []);

  // ---- keyboard capture -------------------------------------------------
  // A hidden native input owns the soft keyboard. It disables predictive text
  // (Android "visible password" variation, like Termux), which avoids the
  // duplicated characters IME composition causes inside xterm's textarea.
  // The input always holds a one-character sentinel so backspace is observable.
  const SENTINEL = ' ';
  const input = useRef<React.ComponentRef<typeof TextInput>>(null);
  const [inputValue, setInputValue] = useState(SENTINEL);
  const focusInput = useCallback(() => {
    input.current?.blur();
    setTimeout(() => input.current?.focus(), 30);
  }, []);
  const sendTyped = useCallback(
    (text: string) => {
      let data = text;
      if (modsRef.current.ctrl) data = applyCtrl(data.slice(0, 1)) + data.slice(1);
      if (modsRef.current.alt) data = `\x1b${data}`;
      if (modsRef.current.ctrl || modsRef.current.alt) setMods({ ctrl: false, alt: false });
      send(data.replace(/\n/g, '\r'));
    },
    [send]
  );
  // Diff against what the field held last time: robust to fast input and to
  // keyboards that replace whole words (autocorrect, swipe typing).
  const lastText = useRef(SENTINEL);
  const onInputChange = useCallback(
    (text: string) => {
      const prev = lastText.current;
      let common = 0;
      while (common < prev.length && common < text.length && prev[common] === text[common]) common++;
      const removed = prev.length - common;
      const added = text.slice(common);
      if (removed > 0) send('\x7f'.repeat(removed));
      if (added) sendTyped(added);
      if (text.length === 0) {
        // Backspaced past the sentinel: restore it so the next backspace is seen too.
        lastText.current = SENTINEL;
        setInputValue(SENTINEL);
        return;
      }
      lastText.current = text;
      setInputValue(text);
    },
    [send, sendTyped]
  );
  const onInputSubmit = useCallback(() => {
    send('\r');
    lastText.current = SENTINEL;
    setInputValue(SENTINEL);
  }, [send]);


  const resizeRemote = useCallback(() => {
    const { cols, rows } = size.current;
    // Leading space keeps it out of bash history.
    send(` stty cols ${cols} rows ${rows} 2>/dev/null; clear\n`);
  }, [send]);

  const open = useCallback(async () => {
    if (!device) return;
    setState('connecting');
    shell.current?.close();
    try {
      const s = await withConnection(device, (c) => c.transport.openShell());
      shell.current = s;
      s.onData(writeToTerm);
      setState('open');
    } catch (e) {
      writeToTerm(`\r\n\x1b[31m${e instanceof Error ? e.message : String(e)}\x1b[0m\r\n`);
      toastError(e);
      setState('closed');
    }
  }, [device, writeToTerm]);

  // Open once the web terminal is ready (so we know cols/rows).
  useEffect(() => {
    if (ready) open();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  useEffect(() => {
    if (state !== 'open') return;
    if (!device?.demo) setTimeout(resizeRemote, 400);
    if (initialCommand && !initialSent.current) {
      initialSent.current = true;
      setTimeout(() => send(`${initialCommand}\n`), 900);
    }
  }, [state, resizeRemote, device?.demo, initialCommand, send]);

  useEffect(() => () => shell.current?.close(), []);

  useEffect(() => {
    if (ready) web.current?.injectJavaScript(`window.termSetFontSize(${fontSize}); true;`);
  }, [fontSize, ready]);

  const onMessage = (e: WebViewMessageEvent) => {
    let msg: { type: string; data?: string; cols?: number; rows?: number };
    try {
      msg = JSON.parse(e.nativeEvent.data);
    } catch {
      return;
    }
    if (msg.type === 'tap') {
      focusInput();
      return;
    }
    if (msg.type === 'ready') {
      size.current = { cols: msg.cols ?? 80, rows: msg.rows ?? 24 };
      setReady(true);
    } else if (msg.type === 'resize') {
      size.current = { cols: msg.cols ?? 80, rows: msg.rows ?? 24 };
    } else if (msg.type === 'data' && msg.data !== undefined) {
      let data = msg.data;
      if (modsRef.current.ctrl) data = applyCtrl(data);
      if (modsRef.current.alt) data = `\x1b${data}`;
      if (modsRef.current.ctrl || modsRef.current.alt) setMods({ ctrl: false, alt: false });
      send(data);
    }
  };

  const pressKey = (k: Key) => {
    haptic();
    if (k.mod) {
      setMods((m) => ({ ...m, [k.mod!]: !m[k.mod!] }));
      focusInput();
      return;
    }
    let seq = k.seq ?? '';
    if (mods.ctrl) seq = applyCtrl(seq);
    if (mods.alt) seq = `\x1b${seq}`;
    setMods({ ctrl: false, alt: false });
    send(seq);
  };

  const paste = async () => {
    const text = await Clipboard.getStringAsync();
    if (text) send(text);
  };

  const showSnippets = () =>
    actionSheet(
      snippets.map((s) => ({ label: s.name, icon: 'flash-outline' as const, onPress: () => send(`${s.sudo ? 'sudo ' : ''}${s.command}\n`) })),
      'Run saved command'
    );

  if (Platform.OS === 'web') {
    return <EmptyState icon="terminal" title="Terminal needs the mobile app" message="The interactive terminal runs on Android and iOS." />;
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: BG }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 100 : 0}>
      <Stack.Screen
        options={{
          title: device?.name ?? 'Terminal',
          headerRight: () => (
            <Row gap={0}>
              <IconButton icon="remove" color="#EDECE8" onPress={() => updateSettings({ terminalFontSize: Math.max(8, fontSize - 1) })} accessibilityLabel="Smaller text" />
              <IconButton icon="add" color="#EDECE8" onPress={() => updateSettings({ terminalFontSize: Math.min(24, fontSize + 1) })} accessibilityLabel="Larger text" />
              <IconButton
                icon="ellipsis-vertical"
                color="#EDECE8"
                onPress={() =>
                  actionSheet([
                    { label: 'Paste', icon: 'clipboard-outline', onPress: paste },
                    { label: 'Fit terminal size', icon: 'resize-outline', onPress: resizeRemote },
                    { label: 'Clear screen', icon: 'trash-outline', onPress: () => web.current?.injectJavaScript('window.termClear(); true;') },
                    { label: 'Reconnect', icon: 'refresh', onPress: open },
                  ])
                }
                accessibilityLabel="Terminal options"
              />
            </Row>
          ),
        }}
      />
      <View style={{ flex: 1 }}>
        <WebView
          ref={web}
          originWhitelist={['*']}
          source={{ html: TERMINAL_HTML }}
          onMessage={onMessage}
          style={{ flex: 1, backgroundColor: BG }}
          containerStyle={{ backgroundColor: BG }}
          keyboardDisplayRequiresUserAction={false}
          hideKeyboardAccessoryView
          bounces={false}
          overScrollMode="never"
          automaticallyAdjustContentInsets={false}
          textInteractionEnabled={false}
          javaScriptEnabled
        />
        <TextInput
          ref={input}
          value={inputValue}
          onChangeText={onInputChange}
          onSubmitEditing={onInputSubmit}
          submitBehavior="submit"
          autoCorrect={false}
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          contextMenuHidden
          importantForAutofill="no"
          keyboardType={Platform.OS === 'android' ? 'visible-password' : 'ascii-capable'}
          caretHidden
          style={styles.hiddenInput}
          accessibilityLabel="Terminal input"
        />
        {state === 'closed' && (
          <View style={styles.overlay}>
            <Text style={{ color: '#EDECE8', marginBottom: 12 }}>Session closed</Text>
            <Button title="Reconnect" icon="refresh" onPress={open} />
          </View>
        )}
      </View>
      <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 6) }]}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" contentContainerStyle={{ paddingHorizontal: 6, gap: 6 }}>
          <Pressable onPress={showSnippets} style={[styles.key, { backgroundColor: darkTheme.border }]}>
            <Text style={[styles.keyText, { color: '#FF6469' }]}>⚡</Text>
          </Pressable>
          {KEYS.map((k) => {
            const active = (k.mod === 'ctrl' && mods.ctrl) || (k.mod === 'alt' && mods.alt);
            return (
              <Pressable key={k.label} onPress={() => pressKey(k)} style={({ pressed }) => [styles.key, (pressed || active) && { backgroundColor: '#C9252D' }]}>
                <Text style={styles.keyText}>{k.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  bar: { backgroundColor: darkTheme.surface, paddingTop: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: darkTheme.border },
  key: { minWidth: 42, height: 36, paddingHorizontal: 10, borderRadius: radius.sm, backgroundColor: darkTheme.surfaceAlt, borderWidth: StyleSheet.hairlineWidth, borderColor: darkTheme.border, alignItems: 'center', justifyContent: 'center' },
  keyText: { color: '#EDECE8', fontFamily: darkTheme.mono, fontSize: 14, fontWeight: '600' },
  hiddenInput: { position: 'absolute', left: 0, bottom: 0, width: 2, height: 2, opacity: 0.01, color: 'transparent' },
  overlay: { ...StyleSheet.absoluteFill, backgroundColor: '#101011cc', alignItems: 'center', justifyContent: 'center' },
});
