import { router, Stack } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';

import { actionSheet } from '../../../components/dialogs';
import { Badge, EmptyState, ErrorBanner, ListItem, Loading, Muted, Row, SearchBar, Segmented, StatusDot } from '../../../components/ui';
import { useAction, useCurrentDevice, useRemote } from '../../../lib/hooks';
import { listServices, Service, serviceAction, ServiceAction } from '../../../lib/pi/services';
import { spacing, useTheme } from '../../../theme';

type Filter = 'running' | 'all' | 'failed';

function serviceColor(s: Pick<Service, 'active'>, t: ReturnType<typeof useTheme>) {
  return s.active === 'active' ? t.success : s.active === 'failed' ? t.danger : s.active === 'activating' || s.active === 'deactivating' ? t.warning : t.textFaint;
}

export default function ServicesScreen() {
  const t = useTheme();
  const { id } = useCurrentDevice();
  const { data, error, loading, refreshing, refresh } = useRemote(listServices);
  const { busy, run } = useAction();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('running');

  const list = useMemo(() => {
    const q = query.toLowerCase();
    return (data ?? []).filter(
      (s) =>
        (filter === 'all' || (filter === 'running' ? s.active === 'active' : s.active === 'failed')) &&
        (!q || s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q))
    );
  }, [data, query, filter]);

  const failedCount = (data ?? []).filter((s) => s.active === 'failed').length;

  const doAction = async (s: Service, action: ServiceAction) => {
    await run(`${s.unit}:${action}`, (c) => serviceAction(c, s.unit, action), `${s.name}: ${action} ok`);
    refresh();
  };

  const menu = (s: Service) =>
    actionSheet(
      [
        ...(s.active === 'active'
          ? [
              { label: 'Restart', icon: 'refresh' as const, onPress: () => doAction(s, 'restart') },
              { label: 'Stop', icon: 'stop-circle-outline' as const, onPress: () => doAction(s, 'stop') },
            ]
          : [{ label: 'Start', icon: 'play-circle-outline' as const, onPress: () => doAction(s, 'start') }]),
        s.enabled === 'enabled'
          ? { label: 'Disable at boot', icon: 'close-circle-outline', onPress: () => doAction(s, 'disable') }
          : { label: 'Enable at boot', icon: 'checkmark-circle-outline', onPress: () => doAction(s, 'enable') },
        { label: 'Status & logs', icon: 'document-text-outline', onPress: () => router.push({ pathname: '/device/[deviceId]/service', params: { deviceId: id, unit: s.unit } }) },
      ],
      s.unit
    );

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <Stack.Screen options={{ title: 'Services' }} />
      <View style={{ padding: spacing.md, gap: spacing.sm, backgroundColor: t.bg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }}>
        <SearchBar value={query} onChangeText={setQuery} placeholder="Search services" />
        <Segmented
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'running', label: 'Running' },
            { value: 'all', label: 'All' },
            { value: 'failed', label: failedCount ? `Failed (${failedCount})` : 'Failed' },
          ]}
        />
      </View>
      {error ? (
        <View style={{ padding: spacing.lg }}>
          <ErrorBanner error={error} onRetry={refresh} />
        </View>
      ) : null}
      {loading && !data ? (
        <Loading label="Loading services…" />
      ) : (
        <FlatList
          data={list}
          keyExtractor={(s) => s.unit}
          ItemSeparatorComponent={() => <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.border, marginHorizontal: spacing.lg }} />}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.primary} />}
          ListEmptyComponent={<EmptyState icon="cog-outline" title="No services" message={query ? 'Nothing matches your search.' : undefined} />}
          renderItem={({ item: s }) => (
            <ListItem
              title={s.name}
              subtitle={s.description || s.unit}
              onPress={() => router.push({ pathname: '/device/[deviceId]/service', params: { deviceId: id, unit: s.unit } })}
              onLongPress={() => menu(s)}
              right={
                <Row gap={8}>
                  {busy?.startsWith(`${s.unit}:`) ? <Muted>…</Muted> : null}
                  {s.enabled === 'enabled' && <Badge label="BOOT" color={t.info} />}
                  <Row gap={5}>
                    <StatusDot color={serviceColor(s, t)} />
                    <Muted style={{ fontSize: 12 }}>{s.sub}</Muted>
                  </Row>
                </Row>
              }
            />
          )}
        />
      )}
    </View>
  );
}
