import { Stack, useLocalSearchParams } from 'expo-router';
import React from 'react';
import { View } from 'react-native';

import { confirm } from '../../../components/dialogs';
import { Button, Card, ErrorBanner, Loading, Mono, OutputBox, Row, Screen, SectionLabel } from '../../../components/ui';
import { useAction, useRemote } from '../../../lib/hooks';
import { journal, serviceAction, ServiceAction, serviceStatus } from '../../../lib/pi/services';
import { spacing, useTheme } from '../../../theme';

export default function ServiceDetail() {
  const t = useTheme();
  const { unit } = useLocalSearchParams<{ unit: string }>();
  const name = String(unit);
  const status = useRemote((c) => serviceStatus(c, name), [name]);
  const logs = useRemote((c) => journal(c, { unit: name, lines: 150 }), [name]);
  const { busy, run } = useAction();

  const active = /Active: active/.test(status.data ?? '');
  const enabled = /;\s*enabled;/.test(status.data ?? '');

  const act = async (action: ServiceAction) => {
    if ((action === 'stop' || action === 'disable') && /^(ssh|sshd)\.service$/.test(name)) {
      const ok = await confirm({ title: 'Stop SSH?', message: 'This will cut off OpenPi Manager from this device.', destructive: true, confirmText: 'Stop anyway' });
      if (!ok) return;
    }
    await run(action, (c) => serviceAction(c, name, action), `${action} ok`);
    status.refresh();
    logs.refresh();
  };

  return (
    <Screen refreshing={status.refreshing || logs.refreshing} onRefresh={() => (status.refresh(), logs.refresh())}>
      <Stack.Screen options={{ title: name.replace(/\.service$/, '') }} />
      <ErrorBanner error={status.error} onRetry={status.refresh} />
      <Row gap={spacing.sm} style={{ flexWrap: 'wrap' }}>
        {active ? (
          <>
            <Button small icon="refresh" title="Restart" loading={busy === 'restart'} onPress={() => act('restart')} />
            <Button small icon="stop" variant="secondary" title="Stop" loading={busy === 'stop'} onPress={() => act('stop')} />
            <Button small icon="reload" variant="secondary" title="Reload" loading={busy === 'reload'} onPress={() => act('reload')} />
          </>
        ) : (
          <Button small icon="play" title="Start" loading={busy === 'start'} onPress={() => act('start')} />
        )}
        {enabled ? (
          <Button small variant="secondary" icon="close-circle-outline" title="Disable" loading={busy === 'disable'} onPress={() => act('disable')} />
        ) : (
          <Button small variant="secondary" icon="checkmark-circle-outline" title="Enable" loading={busy === 'enable'} onPress={() => act('enable')} />
        )}
      </Row>

      <SectionLabel>Status</SectionLabel>
      <Card>{status.loading && !status.data ? <Loading /> : <Mono>{status.data}</Mono>}</Card>

      <SectionLabel>Recent logs</SectionLabel>
      <ErrorBanner error={logs.error} onRetry={logs.refresh} />
      {logs.loading && !logs.data ? <Loading /> : <OutputBox text={logs.data ?? ''} maxHeight={480} />}
      <View style={{ height: spacing.xl }} />
      <Mono style={{ color: t.textFaint, fontSize: 11 }} selectable={false}>
        journalctl -u {name} -n 150
      </Mono>
    </Screen>
  );
}
