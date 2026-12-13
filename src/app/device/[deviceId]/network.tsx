import { Ionicons } from '@expo/vector-icons';
import { Stack } from 'expo-router';
import React, { useState } from 'react';
import { View } from 'react-native';

import { confirm, prompt } from '../../../components/dialogs';
import { Badge, Body, Button, Card, ErrorBanner, Field, KeyValue, ListCard, ListItem, Loading, Muted, OutputBox, Row, Screen, SectionLabel } from '../../../components/ui';
import { useAction, useRemote } from '../../../lib/hooks';
import { connectWifi, listeningPorts, listInterfaces, networkSummary, ping, scanWifi, WifiNetwork, wifiInfo } from '../../../lib/pi/network';
import { formatBytes } from '../../../lib/shell';
import { spacing, useTheme } from '../../../theme';

function signalIcon(signal: number) {
  return signal > 66 ? 'wifi' : signal > 33 ? 'wifi-outline' : 'cellular-outline';
}

export default function NetworkScreen() {
  const t = useTheme();
  const ifaces = useRemote(listInterfaces);
  const summary = useRemote(networkSummary);
  const wifi = useRemote(wifiInfo);
  const { busy, run } = useAction();
  const [networks, setNetworks] = useState<WifiNetwork[] | null>(null);
  const [pingHost, setPingHost] = useState('1.1.1.1');
  const [pingOut, setPingOut] = useState<string | null>(null);
  const [ports, setPorts] = useState<string | null>(null);

  const scan = async () => {
    const r = await run('scan', scanWifi);
    if (r) setNetworks(r);
  };

  const join = async (n: WifiNetwork) => {
    const secured = !!n.security && n.security !== '--';
    const pw = secured ? await prompt({ title: `Join ${n.ssid}`, message: 'Wi-Fi password', secure: true, confirmText: 'Connect' }) : '';
    if (pw === null) return;
    if (!(await confirm({ title: `Switch the Pi to ${n.ssid}?`, message: 'If the Pi is connected to this phone over Wi-Fi, the SSH session may drop and the IP address may change.', confirmText: 'Connect' }))) return;
    await run('join', (c) => connectWifi(c, n.ssid, pw), `Connected to ${n.ssid}`);
    wifi.refresh();
    ifaces.refresh();
  };

  return (
    <Screen title="Network" titleMuted="& Wi-Fi" refreshing={ifaces.refreshing} onRefresh={() => (ifaces.refresh(), summary.refresh(), wifi.refresh())}>
      <Stack.Screen options={{ title: '' }} />
      <ErrorBanner error={ifaces.error} onRetry={ifaces.refresh} />

      {(summary.data || wifi.data) && (
        <Card>
          {wifi.data && (
            <Row style={{ marginBottom: spacing.sm }}>
              <Ionicons name="wifi" size={20} color={t.primary} />
              <Body style={{ fontWeight: '600', flex: 1 }}>{wifi.data.ssid}</Body>
              {wifi.data.signal !== null && <Badge label={`${wifi.data.signal} dBm`} color={wifi.data.signal > -60 ? t.success : wifi.data.signal > -75 ? t.warning : t.danger} />}
            </Row>
          )}
          {summary.data && (
            <>
              <KeyValue label="Gateway" value={summary.data.gateway || '—'} mono />
              <KeyValue label="DNS" value={summary.data.dns.join(', ') || '—'} mono />
            </>
          )}
        </Card>
      )}

      <SectionLabel>Interfaces</SectionLabel>
      {ifaces.loading && !ifaces.data ? (
        <Loading />
      ) : (
        (ifaces.data ?? [])
          .filter((i) => i.name !== 'lo')
          .map((i) => (
            <Card key={i.name} style={{ marginBottom: spacing.sm }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Body style={{ fontWeight: '600' }}>{i.name}</Body>
                <Badge label={i.state} color={i.state === 'UP' ? t.success : i.state === 'DOWN' ? t.danger : t.textMuted} />
              </Row>
              {i.addresses.map((a) => (
                <KeyValue key={a.address} label={a.family === 'inet' ? 'IPv4' : 'IPv6'} value={`${a.address}/${a.prefix}`} mono />
              ))}
              {!!i.mac && <KeyValue label="MAC" value={i.mac} mono />}
              {(i.rxBytes > 0 || i.txBytes > 0) && <KeyValue label="Traffic" value={`↓ ${formatBytes(i.rxBytes)}  ↑ ${formatBytes(i.txBytes)}`} />}
            </Card>
          ))
      )}

      <SectionLabel right={<Button small variant="secondary" icon="search" title="Scan" loading={busy === 'scan'} onPress={scan} />}>Wi-Fi networks</SectionLabel>
      {networks ? (
        <ListCard>
          {networks.map((n) => (
            <ListItem
              key={n.ssid}
              icon={signalIcon(n.signal)}
              iconColor={n.inUse ? t.success : t.textMuted}
              title={n.ssid}
              subtitle={`${n.signal}% · ${n.security || 'open'}`}
              right={n.inUse ? <Badge label="CONNECTED" color={t.success} /> : undefined}
              onPress={n.inUse ? undefined : () => join(n)}
            />
          ))}
        </ListCard>
      ) : (
        <Muted>Scan to list nearby networks (requires NetworkManager, default since Raspberry Pi OS Bookworm).</Muted>
      )}

      <SectionLabel>Diagnostics</SectionLabel>
      <Card>
        <Row style={{ alignItems: 'flex-end' }}>
          <View style={{ flex: 1 }}>
            <Field label="Ping from the Pi" value={pingHost} onChangeText={setPingHost} placeholder="host or IP" />
          </View>
          <View style={{ marginBottom: spacing.md }}>
            <Button
              small
              icon="pulse"
              title="Ping"
              loading={busy === 'ping'}
              onPress={async () => {
                const out = await run('ping', (c) => ping(c, pingHost));
                if (out !== undefined) setPingOut(out);
              }}
            />
          </View>
        </Row>
        {pingOut !== null && <OutputBox text={pingOut} maxHeight={260} />}
        <View style={{ height: spacing.md }} />
        <Button
          small
          variant="secondary"
          icon="list"
          title="Show listening ports"
          loading={busy === 'ports'}
          onPress={async () => {
            const out = await run('ports', listeningPorts);
            if (out !== undefined) setPorts(out);
          }}
        />
        {ports !== null && <OutputBox text={ports} maxHeight={320} style={{ marginTop: spacing.md }} />}
      </Card>
    </Screen>
  );
}
