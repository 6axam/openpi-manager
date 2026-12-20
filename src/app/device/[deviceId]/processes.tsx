import { router, Stack } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';

import { Text } from '../../../components/Text';

import { Bar } from '../../../components/charts';
import { actionSheet, confirm } from '../../../components/dialogs';
import { ErrorBanner, IconButton, Loading, Muted, Row, SearchBar, Segmented } from '../../../components/ui';
import { useAction, useCurrentDevice, useRemote } from '../../../lib/hooks';
import { buildTree, computeProcs, isKernelThread, killProcess, Proc, ProcSample, ProcSort, ProcTreeRow, sampleProcesses, sortProcs, summarize } from '../../../lib/pi/processes';
import { formatBytes } from '../../../lib/shell';
import { useAppStore } from '../../../lib/store/appStore';
import { spacing, useTheme } from '../../../theme';

export default function ProcessesScreen() {
  const t = useTheme();
  const { id, device } = useCurrentDevice();
  const pollMs = useAppStore((s) => Math.max(2000, s.settings.pollIntervalMs));
  const [sort, setSort] = useState<ProcSort>('cpu');
  const [tree, setTree] = useState(false);
  const [query, setQuery] = useState('');
  const [live, setLive] = useState(true);
  const [showKernel, setShowKernel] = useState(false);
  const sample = useRemote(sampleProcesses, [], { intervalMs: live ? pollMs : undefined });
  const prev = useRef<ProcSample | undefined>(undefined);
  const [procs, setProcs] = useState<Proc[]>([]);
  const { run } = useAction();

  useEffect(() => {
    const cur = sample.data;
    if (!cur) return;
    setProcs(computeProcs(prev.current, cur));
    prev.current = cur;
  }, [sample.data]);

  const rows: ProcTreeRow[] = useMemo(() => {
    const q = query.toLowerCase();
    const base = procs.filter((p) => showKernel || !isKernelThread(p));
    if (q) {
      return sortProcs(
        base.filter((p) => p.command.toLowerCase().includes(q) || p.args.toLowerCase().includes(q) || p.user.toLowerCase() === q || String(p.pid) === q),
        sort
      ).map((p) => ({ ...p, depth: 0 }));
    }
    if (tree) return buildTree(base, sort);
    return sortProcs(base, sort)
      .slice(0, 150)
      .map((p) => ({ ...p, depth: 0 }));
  }, [procs, query, sort, tree, showKernel]);

  const summary = useMemo(() => summarize(procs), [procs]);
  const ncpu = sample.data?.ncpu ?? 1;
  const totalCpu = Math.min(100, procs.reduce((a, p) => a + p.cpu, 0) / ncpu);
  const totalRss = procs.reduce((a, p) => a + p.rssKb, 0);

  const kill = async (p: Proc, signal: 'TERM' | 'KILL') => {
    const ok = await confirm({
      title: `${signal === 'KILL' ? 'Force kill' : 'Stop'} ${p.command} (${p.pid})?`,
      message: p.args,
      destructive: true,
      confirmText: signal === 'KILL' ? 'Force kill' : 'Stop',
    });
    if (!ok) return;
    await run(`kill:${p.pid}`, (c) => killProcess(c, p.pid, signal, p.user !== device?.username), `Sent SIG${signal} to ${p.pid}`);
    sample.refresh();
  };

  const open = (p: Proc) => router.push({ pathname: '/device/[deviceId]/process', params: { deviceId: id, pid: String(p.pid) } });

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <Stack.Screen
        options={{
          title: 'Processes',
          headerRight: () => (
            <Row gap={8}>
              <IconButton filled icon={tree ? 'git-network' : 'git-network-outline'} onPress={() => setTree((v) => !v)} accessibilityLabel="Toggle tree view" />
              <IconButton filled icon={live ? 'pause' : 'play'} onPress={() => setLive((v) => !v)} accessibilityLabel={live ? 'Pause' : 'Resume'} />
            </Row>
          ),
        }}
      />
      <View style={{ padding: spacing.md, gap: spacing.sm, backgroundColor: t.bg }}>
        {procs.length > 0 && (
          <Row style={{ justifyContent: 'space-between' }}>
            <Stat label="CPU" value={`${totalCpu.toFixed(0)}%`} color={totalCpu > 80 ? t.danger : totalCpu > 50 ? t.warning : t.text} />
            <Stat label="Tasks" value={String(summary.total)} />
            <Stat label="Running" value={String(summary.running)} />
            <Stat label="Threads" value={String(summary.threads)} />
            <Stat label="Zombie" value={String(summary.zombie)} color={summary.zombie ? t.warning : t.text} />
            <Stat label="RSS" value={formatBytes(totalRss * 1024, 0)} />
          </Row>
        )}
        <SearchBar value={query} onChangeText={setQuery} placeholder="Filter by name, user or PID" />
        <Segmented
          value={sort}
          onChange={setSort}
          options={[
            { value: 'cpu', label: 'CPU' },
            { value: 'mem', label: 'Memory' },
            { value: 'pid', label: 'PID' },
            { value: 'name', label: 'Name' },
          ]}
        />
        <Row style={{ justifyContent: 'space-between' }}>
          <Muted style={{ fontSize: 11 }}>
            {live ? `Live · every ${pollMs / 1000}s` : 'Paused'} · CPU 100% = one core{tree ? ' · tree view' : ''}
          </Muted>
          <Pressable onPress={() => setShowKernel((v) => !v)} hitSlop={8}>
            <Text style={{ color: t.primary, fontSize: 12 }}>{showKernel ? 'Hide' : 'Show'} kernel threads</Text>
          </Pressable>
        </Row>
      </View>
      {sample.error ? (
        <View style={{ padding: spacing.lg }}>
          <ErrorBanner error={sample.error} onRetry={sample.refresh} />
        </View>
      ) : null}
      {sample.loading && !sample.data ? (
        <Loading />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(p) => String(p.pid)}
          initialNumToRender={30}
          refreshControl={<RefreshControl refreshing={sample.refreshing} onRefresh={sample.refresh} tintColor={t.primary} />}
          renderItem={({ item: p }) => (
            <Pressable
              onPress={() => open(p)}
              onLongPress={() =>
                actionSheet(
                  [
                    { label: 'Details', icon: 'information-circle-outline', onPress: () => open(p) },
                    { label: 'Stop (SIGTERM)', icon: 'stop-circle-outline', onPress: () => kill(p, 'TERM') },
                    { label: 'Force kill (SIGKILL)', icon: 'skull-outline', destructive: true, onPress: () => kill(p, 'KILL') },
                  ],
                  `${p.command} · PID ${p.pid} · ${p.user}`
                )
              }
              style={({ pressed }) => [
                { flexDirection: 'row', alignItems: 'center', gap: 8, paddingRight: spacing.lg, paddingLeft: spacing.lg + p.depth * 14, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.border },
                pressed && { backgroundColor: t.surfaceAlt },
              ]}
            >
              {p.depth > 0 && <Text style={{ color: t.textFaint, fontSize: 12 }}>└</Text>}
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={{ color: t.text, fontSize: 14, fontWeight: '500' }}>
                  {p.command} <Text style={{ color: t.textFaint, fontWeight: '400', fontSize: 12 }}>{p.pid}</Text>
                  {p.state === 'Z' && <Text style={{ color: t.warning, fontSize: 11 }}> zombie</Text>}
                </Text>
                <Text numberOfLines={1} style={{ color: t.textFaint, fontSize: 11, fontFamily: t.mono, marginTop: 2 }}>
                  {p.user} · {p.args}
                </Text>
                <View style={{ marginTop: 4, width: '60%' }}>
                  <Bar value={Math.min(100, p.cpu / ncpu)} height={3} />
                </View>
              </View>
              <View style={{ alignItems: 'flex-end', width: 70 }}>
                <Text style={{ color: p.cpu > 50 ? t.danger : p.cpu > 15 ? t.warning : t.text, fontVariant: ['tabular-nums'], fontWeight: '600' }}>{p.cpu.toFixed(1)}%</Text>
                <Text style={{ color: t.textMuted, fontSize: 12, fontVariant: ['tabular-nums'] }}>{formatBytes(p.rssKb * 1024, 0)}</Text>
              </View>
            </Pressable>
          )}
        />
      )}
    </View>
  );
}

function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
  const t = useTheme();
  return (
    <View style={{ alignItems: 'center' }}>
      <Text style={{ color: color ?? t.text, fontWeight: '700', fontSize: 14, fontVariant: ['tabular-nums'] }}>{value}</Text>
      <Text style={{ color: t.textMuted, fontFamily: t.mono, fontSize: 10, textTransform: 'uppercase', marginTop: 1 }}>{label}</Text>
    </View>
  );
}
