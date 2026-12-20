import { Stack, useLocalSearchParams, usePreventRemove } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { confirm, toast, toastError } from '../../../components/dialogs';
import { Badge, Button, ErrorBanner, IconButton, Loading, Muted, Row } from '../../../components/ui';
import { useCurrentDevice, withConnection } from '../../../lib/hooks';
import { readTextFile, writeTextFile } from '../../../lib/pi/files';
import { baseName } from '../../../lib/shell';
import { spacing, useTheme } from '../../../theme';

export default function EditorScreen() {
  const t = useTheme();
  const { device } = useCurrentDevice();
  const params = useLocalSearchParams<{ path: string; sudo?: string }>();
  const path = String(params.path);
  const [sudo, setSudo] = useState(params.sudo === '1');
  const [original, setOriginal] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState<unknown>();
  const [saving, setSaving] = useState(false);
  const [wrap, setWrap] = useState(true);
  const dirty = original !== null && text !== original;

  const load = async () => {
    if (!device) return;
    setError(undefined);
    try {
      const content = await withConnection(device, (c) => readTextFile(c, path, sudo));
      setOriginal(content);
      setText(content);
    } catch (e) {
      setError(e);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device?.id, path, sudo]);

  const [allowLeave, setAllowLeave] = useState(false);
  usePreventRemove(dirty && !allowLeave, ({ repeat }) => {
    confirm({ title: 'Discard changes?', message: 'You have unsaved changes.', confirmText: 'Discard', destructive: true }).then((ok) => {
      if (ok) {
        setAllowLeave(true);
        setTimeout(repeat, 0);
      }
    });
  });

  const save = async () => {
    if (!device) return;
    setSaving(true);
    try {
      await withConnection(device, (c) => writeTextFile(c, path, text, sudo));
      setOriginal(text);
      toast('Saved', 'success');
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (!sudo && /permission denied/i.test(msg)) {
        if (await confirm({ title: 'Permission denied', message: 'Save this file with sudo?', confirmText: 'Save with sudo' })) {
          try {
            await withConnection(device, (c) => writeTextFile(c, path, text, true));
            setSudo(true);
            setOriginal(text);
            toast('Saved with sudo', 'success');
          } catch (e2) {
            toastError(e2);
          }
        }
      } else toastError(e);
    } finally {
      setSaving(false);
    }
  };

  const lines = text.split('\n').length;

  const editor = (
    <TextInput
      value={text}
      onChangeText={setText}
      multiline
      autoCapitalize="none"
      autoCorrect={false}
      spellCheck={false}
      scrollEnabled={wrap}
      textAlignVertical="top"
      style={{
        flex: 1,
        minHeight: '100%',
        color: t.text,
        fontFamily: t.mono,
        fontSize: 13,
        lineHeight: 19,
        padding: spacing.md,
        backgroundColor: t.surface,
      }}
    />
  );

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
      <Stack.Screen
        options={{
          title: baseName(path),
          headerRight: () => (
            <Row gap={8}>
              <IconButton filled icon={wrap ? 'return-down-back' : 'arrow-forward'} onPress={() => setWrap((w) => !w)} accessibilityLabel="Toggle line wrap" />
              <Button small title={dirty ? 'Save' : 'Saved'} disabled={!dirty} loading={saving} onPress={save} />
            </Row>
          ),
        }}
      />
      <Row style={{ paddingHorizontal: spacing.md, paddingVertical: 6, justifyContent: 'space-between', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }}>
        <Muted numberOfLines={1} style={{ flex: 1, fontFamily: t.mono, fontSize: 11 }}>
          {path}
        </Muted>
        <Row gap={6}>
          {sudo && <Badge label="SUDO" color={t.danger} />}
          {dirty && <Badge label="MODIFIED" color={t.warning} />}
          <Muted style={{ fontSize: 11, fontFamily: t.mono }}>{lines} lines</Muted>
        </Row>
      </Row>
      {error ? (
        <View style={{ padding: spacing.lg }}>
          <ErrorBanner error={error} onRetry={load} />
          {!sudo && <Button variant="secondary" title="Open with sudo" icon="shield-outline" onPress={() => setSudo(true)} />}
        </View>
      ) : original === null ? (
        <Loading />
      ) : wrap ? (
        editor
      ) : (
        <ScrollView horizontal style={{ flex: 1 }} contentContainerStyle={{ minWidth: '100%' }}>
          <ScrollView>{editor}</ScrollView>
        </ScrollView>
      )}
    </KeyboardAvoidingView>
  );
}
