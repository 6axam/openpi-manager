import * as Clipboard from 'expo-clipboard';
import { Stack } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { View } from 'react-native';

import { toast } from '../../../components/dialogs';
import { ErrorBanner, IconButton, Loading, Muted, OutputBox, Row, Screen, SearchBar, Segmented } from '../../../components/ui';
import { useRemote } from '../../../lib/hooks';
import { journal } from '../../../lib/pi/services';
import type { Connection } from '../../../lib/ssh/connection';
import { spacing } from '../../../theme';

type Source = 'journal' | 'errors' | 'kernel' | 'boot';

async function fetchLogs(c: Connection, source: Source): Promise<string> {
  switch (source) {
    case 'journal':
      return journal(c, { lines: 300 });
    case 'errors':
      return journal(c, { lines: 300, priority: 'err' });
    case 'boot':
      return journal(c, { lines: 400, boot: true });
    case 'kernel': {
      const r = await c.run('dmesg -T 2>/dev/null | tail -n 300', { check: false, tag: 'logs.dmesg' });
      if (r.code === 0 && r.output.trim()) return r.output;
      return (await c.run('dmesg -T | tail -n 300', { sudo: true, tag: 'logs.dmesg' })).output;
    }
  }
}

export default function LogsScreen() {
  const [source, setSource] = useState<Source>('journal');
  const [filter, setFilter] = useState('');
  const [follow, setFollow] = useState(false);
  const logs = useRemote((c) => fetchLogs(c, source), [source], { intervalMs: follow ? 5000 : undefined });

  const text = useMemo(() => {
    const raw = logs.data ?? '';
    if (!filter) return raw;
    const f = filter.toLowerCase();
    return raw
      .split('\n')
      .filter((l) => l.toLowerCase().includes(f))
      .join('\n');
  }, [logs.data, filter]);

  return (
    <Screen title="System" titleMuted="logs" refreshing={logs.refreshing} onRefresh={logs.refresh}>
      <Stack.Screen
        options={{
          title: '',
          headerRight: () => (
            <Row gap={8}>
              <IconButton filled icon={follow ? 'pause-circle' : 'play-circle-outline'} onPress={() => setFollow((f) => !f)} accessibilityLabel="Auto refresh" />
              <IconButton filled icon="copy-outline" onPress={() => Clipboard.setStringAsync(text).then(() => toast('Logs copied'))} accessibilityLabel="Copy logs" />
            </Row>
          ),
        }}
      />
      <Segmented
        value={source}
        onChange={setSource}
        options={[
          { value: 'journal', label: 'System' },
          { value: 'errors', label: 'Errors' },
          { value: 'boot', label: 'This boot' },
          { value: 'kernel', label: 'Kernel' },
        ]}
      />
      <View style={{ height: spacing.sm }} />
      <SearchBar value={filter} onChangeText={setFilter} placeholder="Filter lines" />
      <View style={{ height: spacing.sm }} />
      {follow && <Muted style={{ marginBottom: 6 }}>Auto-refreshing every 5s</Muted>}
      <ErrorBanner error={logs.error} onRetry={logs.refresh} />
      {logs.loading && !logs.data ? <Loading /> : <OutputBox text={text} style={{ minHeight: 400 }} />}
    </Screen>
  );
}
