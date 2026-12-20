import * as Clipboard from 'expo-clipboard';
import { router, Stack, useLocalSearchParams, usePreventRemove } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, ScrollViewInstance, StyleSheet, TextInput, View } from 'react-native';

import { confirm, toast } from '../../../components/dialogs';
import { Badge, Button, InfoBanner, Mono, Muted, Row } from '../../../components/ui';
import { useCurrentDevice, withConnection } from '../../../lib/hooks';
import { cleanTerminalOutput, StreamHandle } from '../../../lib/ssh/connection';
import { useTaskStore } from '../../../lib/tasks';
import { radius, spacing, useTheme } from '../../../theme';

const MAX_CHARS = 200_000;

export default function TaskScreen() {
  const t = useTheme();
  const { device } = useCurrentDevice();
  const { taskId } = useLocalSearchParams<{ taskId: string }>();
  const spec = useTaskStore((s) => s.pending[String(taskId)]);
  const [raw, setRaw] = useState('');
  const [state, setState] = useState<'running' | 'done' | 'failed'>('running');
  const [code, setCode] = useState<number | null>(null);
  const [input, setInput] = useState('');
  const handle = useRef<StreamHandle | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  const buf = useRef('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (!device || !spec || started.current) return;
    started.current = true;
    const append = (chunk: string) => {
      buf.current += chunk;
      if (buf.current.length > MAX_CHARS) buf.current = buf.current.slice(-MAX_CHARS);
      if (!timer.current)
        timer.current = setTimeout(() => {
          timer.current = null;
          setRaw(buf.current);
        }, 120);
    };
    (async () => {
      try {
        const h = await withConnection(device, (c) => c.stream(spec.command, append, { sudo: spec.sudo, tag: 'task' }));
        handle.current = h;
        const exit = await h.done;
        setRaw(buf.current);
        setCode(exit);
        setState(exit === 0 ? 'done' : 'failed');
      } catch (e) {
        append(`\n${e instanceof Error ? e.message : String(e)}\n`);
        setRaw(buf.current);
        setState('failed');
      }
    })();
  }, [device, spec]);

  const [allowLeave, setAllowLeave] = useState(false);
  usePreventRemove(state === 'running' && !allowLeave, ({ repeat }) => {
    confirm({ title: 'Stop this task?', message: 'Leaving will cancel the running command.', confirmText: 'Stop & leave', destructive: true }).then((ok) => {
      if (ok) {
        handle.current?.cancel();
        setAllowLeave(true);
        setTimeout(repeat, 0);
      }
    });
  });

  useEffect(() => () => handle.current?.cancel(), []);

  if (!spec) return <InfoBanner>This task is no longer available.</InfoBanner>;

  const text = cleanTerminalOutput(raw);

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <Stack.Screen options={{ title: spec.title }} />
      <View style={{ padding: spacing.md, gap: 6, backgroundColor: t.bg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Mono numberOfLines={2} style={{ flex: 1, color: t.textMuted }}>
            {spec.sudo ? 'sudo ' : ''}
            {spec.command}
          </Mono>
          {state === 'running' ? <Badge label="RUNNING" color={t.warning} /> : state === 'done' ? <Badge label="DONE" color={t.success} /> : <Badge label={code !== null ? `EXIT ${code}` : 'FAILED'} color={t.danger} />}
        </Row>
        {spec.description && <Muted>{spec.description}</Muted>}
      </View>
      <ScrollView
        ref={scroll}
        style={{ flex: 1, backgroundColor: '#101011' }}
        contentContainerStyle={{ padding: spacing.md }}
        onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}
      >
        <Mono style={{ color: '#EDECE8' }}>{text || (state === 'running' ? 'Starting…' : '')}</Mono>
      </ScrollView>
      <View style={{ padding: spacing.md, gap: spacing.sm, backgroundColor: t.surface, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.border }}>
        {state === 'done' && spec.successHint && <InfoBanner color={t.success}>{spec.successHint}</InfoBanner>}
        {state === 'running' ? (
          <Row>
            <TextInput
              value={input}
              onChangeText={setInput}
              placeholder="Send input (e.g. y)"
              placeholderTextColor={t.textFaint}
              autoCapitalize="none"
              autoCorrect={false}
              onSubmitEditing={() => {
                handle.current?.write(`${input}\n`);
                setInput('');
              }}
              style={{ flex: 1, color: t.text, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 8 }}
            />
            <Button
              small
              variant="danger"
              title="Cancel"
              icon="stop"
              onPress={() => {
                handle.current?.cancel();
                setState('failed');
              }}
            />
          </Row>
        ) : (
          <Row>
            <Button style={{ flex: 1 }} variant="secondary" icon="copy-outline" title="Copy output" onPress={() => Clipboard.setStringAsync(text).then(() => toast('Copied'))} />
            <Button style={{ flex: 1 }} title="Close" onPress={() => router.back()} />
          </Row>
        )}
      </View>
    </View>
  );
}
