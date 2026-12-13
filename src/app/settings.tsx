import * as LocalAuthentication from 'expo-local-authentication';
import Constants from 'expo-constants';
import * as Linking from 'expo-linking';
import { Stack } from 'expo-router';
import React from 'react';
import { Platform } from 'react-native';

import { toast } from '../components/dialogs';
import { ListCard, ListItem, Muted, Screen, SectionLabel, Segmented, SwitchRow } from '../components/ui';
import { isNativeSshAvailable } from '../lib/ssh/nativeTransport';
import { useAppStore } from '../lib/store/appStore';
import { spacing } from '../theme';

const REPO_URL = 'https://github.com/gd03champ/open-pi-manager';

export default function SettingsScreen() {
  const settings = useAppStore((s) => s.settings);
  const update = useAppStore((s) => s.updateSettings);

  const toggleLock = async (v: boolean) => {
    if (v) {
      if (Platform.OS === 'web' || !(await LocalAuthentication.hasHardwareAsync()) || !(await LocalAuthentication.isEnrolledAsync())) {
        return toast('Set up a fingerprint, face or device PIN first', 'error');
      }
      const r = await LocalAuthentication.authenticateAsync({ promptMessage: 'Enable app lock' });
      if (!r.success) return;
    }
    update({ appLock: v });
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Settings' }} />
      <SectionLabel>Appearance</SectionLabel>
      <Segmented
        value={settings.themeMode}
        onChange={(themeMode) => update({ themeMode })}
        options={[
          { value: 'system', label: 'System' },
          { value: 'light', label: 'Light' },
          { value: 'dark', label: 'Dark' },
        ]}
      />

      <SectionLabel>Dashboard</SectionLabel>
      <Segmented
        value={String(settings.pollIntervalMs) as '1500' | '2500' | '5000' | '10000'}
        onChange={(v) => update({ pollIntervalMs: Number(v) })}
        options={[
          { value: '1500', label: '1.5s' },
          { value: '2500', label: '2.5s' },
          { value: '5000', label: '5s' },
          { value: '10000', label: '10s' },
        ]}
      />
      <Muted style={{ marginTop: 6 }}>How often live stats refresh. Slower saves battery.</Muted>
      <Segmented
        value={settings.temperatureUnit}
        onChange={(temperatureUnit) => update({ temperatureUnit })}
        options={[
          { value: 'C', label: '°C' },
          { value: 'F', label: '°F' },
        ]}
      />

      <SectionLabel>Security</SectionLabel>
      <ListCard>
        <SwitchRow title="App lock" subtitle="Require biometrics / device PIN to open the app" value={settings.appLock} onValueChange={toggleLock} />
      </ListCard>

      <SectionLabel>About</SectionLabel>
      <ListCard>
        <ListItem icon="information-circle-outline" title="Pi Manager" subtitle={`Version ${Constants.expoConfig?.version ?? '—'} · ${isNativeSshAvailable() ? 'native SSH' : 'demo only (no native SSH)'}`} />
        <ListItem icon="logo-github" title="Source code" subtitle="Free & open source (MIT). Contributions welcome!" chevron onPress={() => Linking.openURL(REPO_URL)} />
        <ListItem icon="bug-outline" title="Report an issue" chevron onPress={() => Linking.openURL(`${REPO_URL}/issues`)} />
      </ListCard>
      <Muted style={{ marginTop: spacing.lg, textAlign: 'center' }}>No accounts, no tracking, no subscriptions. Your devices and credentials stay on this phone.</Muted>
    </Screen>
  );
}
