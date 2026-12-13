import { DMSans_400Regular, DMSans_500Medium, DMSans_600SemiBold, DMSans_700Bold, useFonts } from '@expo-google-fonts/dm-sans';
import { Ionicons } from '@expo/vector-icons';
import * as LocalAuthentication from 'expo-local-authentication';
import { router, Stack, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useRef, useState } from 'react';
import { AppState, Platform, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { DialogHost } from '../components/dialogs';
import { TelemetryConsent } from '../components/TelemetryConsent';
import { applyTelemetryConsent, logScreen } from '../lib/flavor/telemetry';
import { FONT } from '../components/Text';
import { Button, H2, IconButton, Loading, Muted } from '../components/ui';
import { setupNotificationHandling } from '../lib/flavor/push';
import { useAppStore } from '../lib/store/appStore';
import { useTheme } from '../theme';

function AppLock({ children }: { children: React.ReactNode }) {
  const enabled = useAppStore((s) => s.settings.appLock);
  const [locked, setLocked] = useState(enabled && Platform.OS !== 'web');
  const t = useTheme();
  const backgroundedAt = useRef<number | null>(null);

  const unlock = async () => {
    const r = await LocalAuthentication.authenticateAsync({ promptMessage: 'Unlock OpenPi Manager' });
    if (r.success) setLocked(false);
  };

  useEffect(() => {
    if (!enabled || Platform.OS === 'web') return;
    if (locked) unlock();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'background') backgroundedAt.current = Date.now();
      // Re-lock after 60s in the background.
      if (s === 'active' && backgroundedAt.current && Date.now() - backgroundedAt.current > 60_000) {
        setLocked(true);
        unlock();
      }
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  return (
    <View style={{ flex: 1 }}>
      {children}
      {locked && (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: t.bg, alignItems: 'center', justifyContent: 'center', gap: 12 }]}>
          <Ionicons name="lock-closed" size={48} color={t.primary} />
          <H2>OpenPi Manager is locked</H2>
          <Muted>Authenticate to continue</Muted>
          <Button title="Unlock" icon="finger-print" onPress={unlock} style={{ marginTop: 12 }} />
        </View>
      )}
    </View>
  );
}

export default function RootLayout() {
  const t = useTheme();
  const storeHydrated = useAppStore((s) => s.hydrated);
  const [fontsLoaded, fontError] = useFonts({ DMSans_400Regular, DMSans_500Medium, DMSans_600SemiBold, DMSans_700Bold });
  const hydrated = storeHydrated && (fontsLoaded || !!fontError);

  const pathname = usePathname();
  const telemetry = useAppStore((s) => s.settings.telemetry);
  useEffect(() => {
    if (hydrated) applyTelemetryConsent(telemetry);
  }, [hydrated, telemetry]);
  useEffect(() => {
    if (hydrated && pathname) logScreen(pathname);
  }, [hydrated, pathname]);

  // Push notifications (official builds): tapping an alert opens that device's Alerts screen.
  useEffect(() => {
    if (!hydrated) return;
    return setupNotificationHandling((deviceId) => {
      if (useAppStore.getState().devices.some((d) => d.id === deviceId)) router.push(`/device/${deviceId}/alerts`);
    });
  }, [hydrated]);

  return (
    <SafeAreaProvider>
      <StatusBar style={t.dark ? 'light' : 'dark'} />
      {!hydrated ? (
        <View style={{ flex: 1, backgroundColor: t.bg }}>
          <Loading />
        </View>
      ) : (
        <AppLock>
          <Stack
            screenOptions={({ navigation }) => ({
              headerStyle: { backgroundColor: t.bg },
              headerTintColor: t.text,
              headerTitleStyle: { color: t.text, fontFamily: FONT.semibold, fontSize: 16 },
              headerTitleAlign: 'center',
              headerShadowVisible: false,
              contentStyle: { backgroundColor: t.bg },
              headerBackVisible: false,
              headerLeft: navigation.canGoBack()
                ? () => <IconButton icon="chevron-back" size={20} filled onPress={() => navigation.goBack()} accessibilityLabel="Back" />
                : undefined,
            })}
          >
            <Stack.Screen name="index" options={{ title: '' }} />
            <Stack.Screen name="device-form" options={{ title: '', presentation: 'modal' }} />
            <Stack.Screen name="settings" options={{ title: '' }} />
            <Stack.Screen name="keys" options={{ title: '' }} />
            <Stack.Screen
              name="device/[deviceId]/terminal"
              options={({ navigation }) => ({
                title: 'Terminal',
                headerStyle: { backgroundColor: '#0d1117' },
                headerTintColor: '#e6edf3',
                headerTitleStyle: { color: '#e6edf3', fontFamily: FONT.semibold, fontSize: 16 },
                headerLeft: () => <IconButton icon="chevron-back" size={20} color="#e6edf3" onPress={() => navigation.goBack()} accessibilityLabel="Back" />,
              })}
            />
          </Stack>
          <DialogHost />
          <TelemetryConsent />
        </AppLock>
      )}
    </SafeAreaProvider>
  );
}
