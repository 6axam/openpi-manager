import { router, Stack } from 'expo-router';
import React, { useState } from 'react';
import { Switch } from 'react-native';

import { confirm, prompt } from '../../../components/dialogs';
import { ErrorBanner, InfoBanner, ListCard, ListItem, Loading, Muted, Screen, SectionLabel } from '../../../components/ui';
import { useAction, useCurrentDevice, useRemote } from '../../../lib/hooks';
import { bootConfigPath, getTimezone, hasRaspiConfig, INTERFACES, readInterfaces, setHostname, setInterface, setTimezone } from '../../../lib/pi/config';
import { getSystemInfo } from '../../../lib/pi/system';
import { useTheme } from '../../../theme';

export default function ConfigScreen() {
  const t = useTheme();
  const { id } = useCurrentDevice();
  const has = useRemote(hasRaspiConfig);
  const ifaces = useRemote(readInterfaces, [], { enabled: has.data === true });
  const info = useRemote(getSystemInfo);
  const tz = useRemote(getTimezone);
  const { busy, run } = useAction();
  const [rebootHint, setRebootHint] = useState(false);

  const toggle = async (ifaceId: string, value: boolean) => {
    if (ifaceId === 'ssh' && !value) {
      const ok = await confirm({ title: 'Disable SSH?', message: 'OpenPi Manager uses SSH. You will lose access until you re-enable it on the Pi.', destructive: true, confirmText: 'Disable' });
      if (!ok) return;
    }
    ifaces.setData((d) => (d ? { ...d, [ifaceId]: value } : d));
    const r = await run(ifaceId, (c) => setInterface(c, ifaceId, value), `${value ? 'Enabled' : 'Disabled'} ${ifaceId.toUpperCase()}`);
    if (r === undefined) ifaces.refresh();
    else if (['i2c', 'spi', 'serial', 'onewire'].includes(ifaceId)) setRebootHint(true);
  };

  return (
    <Screen title="Board" titleMuted="configuration" refreshing={ifaces.refreshing} onRefresh={() => (ifaces.refresh(), info.refresh(), tz.refresh())}>
      <Stack.Screen options={{ title: '' }} />
      {rebootHint && <InfoBanner color={t.warning}>Reboot the Pi for interface changes to take effect.</InfoBanner>}

      <SectionLabel>System</SectionLabel>
      <ListCard>
        <ListItem
          icon="pricetag-outline"
          title="Hostname"
          subtitle={info.data?.hostname ?? '…'}
          chevron
          onPress={async () => {
            const name = await prompt({ title: 'Hostname', message: 'Letters, digits and dashes. Takes effect after reboot.', defaultValue: info.data?.hostname });
            if (name && name !== info.data?.hostname) {
              await run('hostname', (c) => setHostname(c, name), 'Hostname changed — reboot to apply everywhere');
              info.refresh();
            }
          }}
        />
        <ListItem
          icon="time-outline"
          title="Timezone"
          subtitle={tz.data ?? '…'}
          chevron
          onPress={async () => {
            const zone = await prompt({ title: 'Timezone', message: 'e.g. Europe/London, America/New_York, Asia/Kolkata', defaultValue: tz.data });
            if (zone && zone !== tz.data) {
              await run('tz', (c) => setTimezone(c, zone), 'Timezone updated');
              tz.refresh();
            }
          }}
        />
        <ListItem
          icon="document-text-outline"
          title="Edit config.txt"
          subtitle="Boot configuration (overlays, overclocking, display)"
          chevron
          onPress={async () => {
            const path = await run('boot', bootConfigPath);
            if (path) router.push({ pathname: '/device/[deviceId]/editor', params: { deviceId: id, path, sudo: '1' } });
          }}
        />
        <ListItem
          icon="document-outline"
          title="Edit /etc/fstab"
          subtitle="Mount points for drives"
          chevron
          onPress={() => router.push({ pathname: '/device/[deviceId]/editor', params: { deviceId: id, path: '/etc/fstab', sudo: '1' } })}
        />
        <ListItem
          icon="calendar-outline"
          title="Scheduled jobs (cron)"
          subtitle="Add, edit and toggle cron jobs; view systemd timers"
          chevron
          onPress={() => router.push(`/device/${id}/cron`)}
        />
      </ListCard>

      <SectionLabel>Interfaces</SectionLabel>
      <ErrorBanner error={has.error ?? ifaces.error} onRetry={ifaces.refresh} />
      {has.loading ? (
        <Loading />
      ) : has.data === false ? (
        <InfoBanner>raspi-config isn't installed on this device, so interface toggles aren't available.</InfoBanner>
      ) : ifaces.loading && !ifaces.data ? (
        <Loading />
      ) : (
        <ListCard>
          {INTERFACES.map((i) => {
            const v = ifaces.data?.[i.id];
            return (
              <ListItem
                key={i.id}
                title={i.label}
                subtitle={v === null ? 'Not supported on this model' : i.description}
                right={
                  <Switch
                    value={!!v}
                    disabled={v === null || v === undefined || busy === i.id}
                    onValueChange={(val) => toggle(i.id, val)}
                    trackColor={{ true: t.success, false: t.border }}
                    thumbColor={v ? t.primaryText : t.textMuted}
                  />
                }
              />
            );
          })}
        </ListCard>
      )}
      <Muted style={{ marginTop: 12 }}>Uses `raspi-config nonint` under the hood — the same as the official tool.</Muted>
    </Screen>
  );
}
