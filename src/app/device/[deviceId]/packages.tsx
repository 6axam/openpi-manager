import { Stack } from 'expo-router';
import React, { useState } from 'react';
import { View } from 'react-native';

import { confirm } from '../../../components/dialogs';
import { Badge, Body, Button, Card, EmptyState, ErrorBanner, InfoBanner, ListCard, ListItem, Loading, Muted, Row, Screen, SearchBar, SectionLabel } from '../../../components/ui';
import { useAction, useCurrentDevice, useRemote } from '../../../lib/hooks';
import { APT, listUpgradable, PackageHit, rebootRequired, searchPackages } from '../../../lib/pi/packages';
import { startTask } from '../../../lib/tasks';
import { spacing, useTheme } from '../../../theme';

export default function PackagesScreen() {
  const t = useTheme();
  const { id } = useCurrentDevice();
  const upg = useRemote(listUpgradable);
  const reboot = useRemote(rebootRequired);
  const [term, setTerm] = useState('');
  const [hits, setHits] = useState<PackageHit[] | null>(null);
  const { busy, run } = useAction();

  const search = async () => {
    if (!term.trim()) return;
    const r = await run('search', (c) => searchPackages(c, term.trim()));
    if (r) setHits(r);
  };

  const list = upg.data ?? [];

  return (
    <Screen title="Updates &" titleMuted="packages" refreshing={upg.refreshing} onRefresh={() => (upg.refresh(), reboot.refresh())}>
      <Stack.Screen options={{ title: '' }} />
      {reboot.data && (
        <InfoBanner color={t.warning} icon="refresh-circle">
          A reboot is required to finish installing updates.
        </InfoBanner>
      )}
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <Body style={{ fontWeight: '700', fontSize: 17 }}>{upg.loading ? 'Checking…' : list.length ? `${list.length} update${list.length === 1 ? '' : 's'} available` : 'System is up to date'}</Body>
            <Muted style={{ marginTop: 2 }}>Based on the last `apt update`. Refresh the package lists to check again.</Muted>
          </View>
        </Row>
        <Row style={{ marginTop: spacing.md, flexWrap: 'wrap' }}>
          <Button small icon="sync" variant="secondary" title="Refresh lists" onPress={() => startTask(id, { title: 'apt update', command: APT.update, sudo: true, successHint: 'Pull down on the Updates screen to see new updates.' })} />
          <Button
            small
            icon="cloud-download"
            title="Upgrade all"
            disabled={!list.length}
            onPress={async () => {
              if (await confirm({ title: 'Upgrade all packages?', message: 'Runs apt full-upgrade. This can take a while on a Pi; keep the screen open.', confirmText: 'Upgrade' }))
                startTask(id, { title: 'Upgrade all', command: APT.upgrade, sudo: true, successHint: 'Done! Reboot if the kernel or firmware was updated.' });
            }}
          />
          <Button small icon="sparkles-outline" variant="secondary" title="Clean up" onPress={() => startTask(id, { title: 'Autoremove & clean', command: APT.autoremove, sudo: true })} />
        </Row>
      </Card>

      <ErrorBanner error={upg.error} onRetry={upg.refresh} />
      {upg.loading && !upg.data ? (
        <Loading />
      ) : list.length > 0 ? (
        <>
          <SectionLabel>Upgradable</SectionLabel>
          <ListCard>
            {list.map((p) => (
              <ListItem
                key={p.name}
                title={p.name}
                subtitle={`${p.currentVersion} → ${p.newVersion}`}
                right={/security/.test(p.origin) ? <Badge label="SECURITY" color={t.danger} /> : undefined}
                onPress={() => startTask(id, { title: `Upgrade ${p.name}`, command: APT.upgradeOne(p.name), sudo: true })}
              />
            ))}
          </ListCard>
        </>
      ) : null}

      <SectionLabel>Firmware</SectionLabel>
      <ListCard>
        <ListItem
          icon="hardware-chip-outline"
          title="Update bootloader (EEPROM)"
          subtitle="Pi 4 / Pi 5: rpi-eeprom-update -a, applied on next reboot"
          chevron
          onPress={() => startTask(id, { title: 'EEPROM update', command: APT.eeprom, sudo: true, successHint: 'Reboot to apply a pending bootloader update.' })}
        />
      </ListCard>

      <SectionLabel>Install software</SectionLabel>
      <SearchBar value={term} onChangeText={setTerm} placeholder="Search apt packages (e.g. htop)" />
      <Button small style={{ marginTop: spacing.sm, alignSelf: 'flex-start' }} icon="search" title="Search" loading={busy === 'search'} onPress={search} />
      {hits && (
        <View style={{ marginTop: spacing.md }}>
          {hits.length === 0 ? (
            <EmptyState icon="search" title="No packages found" />
          ) : (
            <ListCard>
              {hits.map((h) => (
                <ListItem
                  key={h.name}
                  title={h.name}
                  subtitle={h.description}
                  right={h.installed ? <Badge label="INSTALLED" color={t.success} /> : <Badge label="INSTALL" color={t.primary} />}
                  onPress={async () => {
                    if (h.installed) {
                      if (await confirm({ title: `Remove ${h.name}?`, destructive: true, confirmText: 'Remove' }))
                        startTask(id, { title: `Remove ${h.name}`, command: APT.remove(h.name), sudo: true });
                    } else if (await confirm({ title: `Install ${h.name}?`, message: h.description, confirmText: 'Install' })) {
                      startTask(id, { title: `Install ${h.name}`, command: APT.install(h.name), sudo: true });
                    }
                  }}
                />
              ))}
            </ListCard>
          )}
        </View>
      )}
    </Screen>
  );
}
