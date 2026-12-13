import { Stack, useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';

import { ErrorBanner, KeyValue, Card, Loading, OutputBox, Screen, SectionLabel, Segmented } from '../../../components/ui';
import { useRemote } from '../../../lib/hooks';
import { containerLogs, inspectContainer } from '../../../lib/pi/docker';

interface Inspect {
  Created?: string;
  RestartCount?: number;
  State?: { Status?: string; StartedAt?: string; Health?: { Status?: string } };
  Config?: { Image?: string; Env?: string[] };
  HostConfig?: { RestartPolicy?: { Name?: string } };
  Mounts?: { Source: string; Destination: string }[];
  NetworkSettings?: { Networks?: Record<string, { IPAddress?: string }> };
}

export default function ContainerScreen() {
  const { id, name } = useLocalSearchParams<{ id: string; name: string }>();
  const [tail, setTail] = useState<'100' | '300' | '1000'>('300');
  const logs = useRemote((c) => containerLogs(c, String(id), Number(tail)), [id, tail], { intervalMs: 8000 });
  const info = useRemote((c) => inspectContainer(c, String(id)) as Promise<Inspect | null>, [id]);
  const i = info.data;

  return (
    <Screen refreshing={logs.refreshing} onRefresh={() => (logs.refresh(), info.refresh())}>
      <Stack.Screen options={{ title: String(name ?? 'Container') }} />
      {i && (
        <Card>
          <KeyValue label="Image" value={i.Config?.Image} mono />
          <KeyValue label="Status" value={`${i.State?.Status}${i.State?.Health?.Status ? ` (${i.State.Health.Status})` : ''}`} />
          <KeyValue label="Started" value={i.State?.StartedAt ? new Date(i.State.StartedAt).toLocaleString() : '—'} />
          <KeyValue label="Restart policy" value={`${i.HostConfig?.RestartPolicy?.Name || 'no'} (restarts: ${i.RestartCount ?? 0})`} />
          {Object.entries(i.NetworkSettings?.Networks ?? {}).map(([n, v]) => (
            <KeyValue key={n} label={`Network ${n}`} value={v.IPAddress || '—'} mono />
          ))}
          {(i.Mounts ?? []).slice(0, 6).map((m) => (
            <KeyValue key={m.Destination} label="Mount" value={`${m.Source} → ${m.Destination}`} mono />
          ))}
        </Card>
      )}
      <SectionLabel>Logs</SectionLabel>
      <Segmented
        value={tail}
        onChange={setTail}
        options={[
          { value: '100', label: 'Last 100' },
          { value: '300', label: 'Last 300' },
          { value: '1000', label: 'Last 1000' },
        ]}
      />
      <ErrorBanner error={logs.error} onRetry={logs.refresh} />
      {logs.loading && !logs.data ? <Loading /> : <OutputBox text={logs.data ?? ''} maxHeight={600} style={{ marginTop: 12 }} />}
    </Screen>
  );
}
