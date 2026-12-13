import { Stack } from 'expo-router';
import React, { useState } from 'react';
import { View } from 'react-native';

import { actionSheet, confirm } from '../../../components/dialogs';
import { Badge, Button, Card, Field, IconButton, ListCard, ListItem, Muted, OutputBox, Row, Screen, SectionLabel, SwitchRow } from '../../../components/ui';
import { useAction, useCurrentDevice } from '../../../lib/hooks';
import { useAppStore } from '../../../lib/store/appStore';
import { startTask } from '../../../lib/tasks';
import type { Snippet } from '../../../lib/types';
import { spacing, useTheme } from '../../../theme';

export default function CommandsScreen() {
  const t = useTheme();
  const { id } = useCurrentDevice();
  const snippets = useAppStore((s) => s.snippets);
  const { saveSnippet, removeSnippet } = useAppStore.getState();
  const { busy, run } = useAction();
  const [cmd, setCmd] = useState('');
  const [sudo, setSudo] = useState(false);
  const [output, setOutput] = useState<{ title: string; text: string; code: number } | null>(null);
  const [editing, setEditing] = useState<Partial<Snippet> | null>(null);

  const visible = snippets.filter((s) => s.deviceId === null || s.deviceId === id);

  const exec = async (title: string, command: string, asSudo: boolean) => {
    const r = await run(title, (c) => c.run(command, { sudo: asSudo, check: false, tag: 'snippet.run', timeoutMs: 120000 }));
    if (r) setOutput({ title, text: r.output, code: r.code });
  };

  const menu = (s: Snippet) =>
    actionSheet(
      [
        { label: 'Run', icon: 'play', onPress: () => exec(s.name, s.command, s.sudo) },
        { label: 'Run with live output', icon: 'reader-outline', onPress: () => startTask(id, { title: s.name, command: s.command, sudo: s.sudo }) },
        { label: 'Edit', icon: 'create-outline', onPress: () => setEditing(s) },
        {
          label: 'Delete',
          icon: 'trash-outline',
          destructive: true,
          onPress: async () => {
            if (await confirm({ title: `Delete "${s.name}"?`, destructive: true, confirmText: 'Delete' })) removeSnippet(s.id);
          },
        },
      ],
      s.command
    );

  return (
    <Screen title="Saved" titleMuted="commands">
      <Stack.Screen options={{ title: '', headerRight: () => <IconButton filled icon="add" onPress={() => setEditing({ name: '', command: '', sudo: false, deviceId: null })} accessibilityLabel="New command" /> }} />

      <Card>
        <Field label="Run a command" value={cmd} onChangeText={setCmd} placeholder="e.g. vcgencmd measure_temp" onSubmitEditing={() => cmd && exec(cmd, cmd, sudo)} returnKeyType="go" />
        <Row style={{ justifyContent: 'space-between' }}>
          <Row>
            <Button small title={sudo ? 'sudo: on' : 'sudo: off'} variant={sudo ? 'danger' : 'secondary'} icon="shield-outline" onPress={() => setSudo((s) => !s)} />
            <Button small variant="secondary" title="Save" icon="bookmark-outline" disabled={!cmd} onPress={() => setEditing({ name: cmd.slice(0, 40), command: cmd, sudo, deviceId: null })} />
          </Row>
          <Button small title="Run" icon="play" disabled={!cmd} loading={busy === cmd} onPress={() => exec(cmd, cmd, sudo)} />
        </Row>
      </Card>

      {output && (
        <>
          <SectionLabel right={<Badge label={`exit ${output.code}`} color={output.code === 0 ? t.success : t.danger} />}>{output.title}</SectionLabel>
          <OutputBox text={output.text} maxHeight={360} />
        </>
      )}

      {editing && (
        <>
          <SectionLabel>{editing.id ? 'Edit command' : 'New command'}</SectionLabel>
          <Card>
            <Field label="Name" value={editing.name} onChangeText={(name) => setEditing({ ...editing, name })} autoCapitalize="sentences" />
            <Field label="Command" value={editing.command} onChangeText={(command) => setEditing({ ...editing, command })} multiline />
            <View style={{ marginHorizontal: -spacing.lg }}>
              <SwitchRow title="Run with sudo" value={!!editing.sudo} onValueChange={(v) => setEditing({ ...editing, sudo: v })} />
              <SwitchRow title="Only for this device" value={editing.deviceId === id} onValueChange={(v) => setEditing({ ...editing, deviceId: v ? id : null })} />
            </View>
            <Row style={{ marginTop: spacing.md }}>
              <Button variant="secondary" title="Cancel" style={{ flex: 1 }} onPress={() => setEditing(null)} />
              <Button
                title="Save"
                style={{ flex: 1 }}
                disabled={!editing.name || !editing.command}
                onPress={() => {
                  saveSnippet({ id: editing.id, name: editing.name!, command: editing.command!, sudo: !!editing.sudo, deviceId: editing.deviceId ?? null });
                  setEditing(null);
                }}
              />
            </Row>
          </Card>
        </>
      )}

      <SectionLabel>Saved commands</SectionLabel>
      {visible.length === 0 ? (
        <Muted>No saved commands yet.</Muted>
      ) : (
        <ListCard>
          {visible.map((s) => (
            <ListItem
              key={s.id}
              icon="flash"
              title={s.name}
              subtitle={`${s.sudo ? 'sudo ' : ''}${s.command}`}
              onPress={() => exec(s.name, s.command, s.sudo)}
              onLongPress={() => menu(s)}
              right={busy === s.name ? <Muted>…</Muted> : <IconButton icon="ellipsis-horizontal" size={18} color={t.textFaint} onPress={() => menu(s)} />}
            />
          ))}
        </ListCard>
      )}
      <Muted style={{ marginTop: spacing.md }}>Saved commands are also available from the ⚡ key in the terminal.</Muted>
    </Screen>
  );
}
