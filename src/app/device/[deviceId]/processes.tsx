import { Stack } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { FlatList, RefreshControl, Text, View } from 'react-native';

import { actionSheet, confirm } from '../../../components/dialogs';
import { ErrorBanner, Loading, Muted, Row, SearchBar, Segmented } from '../../../components/ui';
import { useAction, useCurrentDevice, useRemote } from '../../../lib/hooks';
import { killProcess, listProcesses, Proc, ProcSort } from '../../../lib/pi/processes';
import { formatBytes } from '../../../lib/shell';
import { spacing, useTheme } from '../../../theme';

export default function ProcessesScreen() {
  const t = useTheme();
  const { device } = useCurrentDevice();
  const [sort, setSort] = useState<ProcSort>('cpu');
  const [query, setQuery] = useState('');
  const { data, error, loading, refreshing, refresh } = useRemote((c) => listProcesses(c, sort, 100), [sort], { intervalMs: 4000 });
  const { run } = useAction();

  const list = useMemo(() => {
    const q = query.toLowerCase();
    return (data ?? []).filter((p) => !q || p.command.toLowerCase().includes(q) || p.args.toLowerCase().includes(q) || String(p.pid) === q);
  }, [data, query]);

  const kill = async (p: Proc, signal: 'TERM' | 'KILL') => {
    const ok = await confirm({
      title: `${signal === 'KILL' ? 'Force kill' : 'Stop'} ${p.command} (${p.pid})?`,
      message: p.args,
      destructive: true,
      confirmText: signal === 'KILL' ? 'Force kill' : 'Stop',
    });
    if (!ok) return;
    const sudo = p.user !== device?.username;
    await run(`kill:${p.pid}`, (c) => killProcess(c, p.pid, signal, sudo), `Sent SIG${signal} to ${p.pid}`);
    refresh();
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <Stack.Screen options={{ title: 'Processes' }} />
      <View style={{ padding: spacing.md, gap: spacing.sm, backgroundColor: t.surface, borderBottomWidth: 0.5, borderBottomColor: t.border }}>
        <SearchBar value={query} onChangeText={setQuery} placeholder="Filter by name or PID" />
        <Segmented
          value={sort}
          onChange={setSort}
          options={[
            { value: 'cpu', label: 'Top CPU' },
            { value: 'mem', label: 'Top memory' },
          ]}
        />
      </View>
      {error ? (
        <View style={{ padding: spacing.lg }}>
          <ErrorBanner error={error} onRetry={refresh} />
        </View>
      ) : null}
      {loading && !data ? (
        <Loading />
      ) : (
        <FlatList
          data={list}
          keyExtractor={(p) => String(p.pid)}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.primary} />}
          ListHeaderComponent={
            <Row style={{ paddingHorizontal: spacing.lg, paddingVertical: 8 }}>
              <Muted style={{ flex: 1, fontSize: 11, fontWeight: '700' }}>PROCESS</Muted>
              <Muted style={{ width: 52, textAlign: 'right', fontSize: 11, fontWeight: '700' }}>CPU</Muted>
              <Muted style={{ width: 70, textAlign: 'right', fontSize: 11, fontWeight: '700' }}>MEM</Muted>
            </Row>
          }
          renderItem={({ item: p }) => (
            <Row
              style={{ paddingHorizontal: spacing.lg, paddingVertical: 9, borderTopWidth: 0.5, borderTopColor: t.border }}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text
                  onPress={() =>
                    actionSheet(
                      [
                        { label: 'Stop (SIGTERM)', icon: 'stop-circle-outline', onPress: () => kill(p, 'TERM') },
                        { label: 'Force kill (SIGKILL)', icon: 'skull-outline', destructive: true, onPress: () => kill(p, 'KILL') },
                      ],
                      `${p.command} · PID ${p.pid} · ${p.user}`
                    )
                  }
                  numberOfLines={1}
                  style={{ color: t.text, fontSize: 14, fontWeight: '500' }}
                >
                  {p.command} <Text style={{ color: t.textFaint, fontWeight: '400', fontSize: 12 }}>{p.pid}</Text>
                </Text>
                <Text numberOfLines={1} style={{ color: t.textFaint, fontSize: 11, fontFamily: t.mono, marginTop: 2 }}>
                  {p.user} · {p.elapsed} · {p.args}
                </Text>
              </View>
              <Text style={{ width: 52, textAlign: 'right', color: p.cpu > 50 ? t.danger : p.cpu > 15 ? t.warning : t.text, fontVariant: ['tabular-nums'] }}>
                {p.cpu.toFixed(1)}%
              </Text>
              <Text style={{ width: 70, textAlign: 'right', color: t.textMuted, fontSize: 13, fontVariant: ['tabular-nums'] }}>{formatBytes(p.rssKb * 1024, 0)}</Text>
            </Row>
          )}
        />
      )}
    </View>
  );
}
