import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Modal, ScrollView, View } from 'react-native';

import { isOfficial } from '../lib/flavor';
import { applyTelemetryConsent, telemetryAvailable } from '../lib/flavor/telemetry';
import { useAppStore } from '../lib/store/appStore';
import { radius, spacing, useTheme } from '../theme';
import { Body, Button, H2, ListCard, Muted, SwitchRow } from './ui';

/** First-launch, opt-in consent for anonymous telemetry (official builds only). */
export function TelemetryConsent() {
  const t = useTheme();
  const telemetry = useAppStore((s) => s.settings.telemetry);
  const update = useAppStore((s) => s.updateSettings);
  const [analytics, setAnalytics] = useState(false);
  const [crash, setCrash] = useState(false);

  if (!isOfficial || !telemetryAvailable() || telemetry.asked) return null;

  const save = (a: boolean, c: boolean) => {
    const next = { analytics: a, crashReports: c, asked: true };
    update({ telemetry: next });
    applyTelemetryConsent(next);
  };

  return (
    <Modal visible transparent animationType="fade">
      <View style={{ flex: 1, backgroundColor: '#000A', justifyContent: 'center', padding: spacing.lg }}>
        <View style={{ backgroundColor: t.surface, borderRadius: radius.lg, padding: spacing.xl, maxWidth: 460, alignSelf: 'center', width: '100%', maxHeight: '90%' }}>
          <ScrollView>
            <Ionicons name="heart" size={32} color={t.primary} />
            <H2 style={{ marginTop: spacing.sm }}>Help improve OpenPi Manager?</H2>
            <Body style={{ marginTop: spacing.sm, color: t.textMuted }}>
              OpenPi Manager is free and open source. Anonymous statistics and crash reports help prioritise fixes. Both are off unless you turn them on.
            </Body>
            <View style={{ marginVertical: spacing.lg }}>
              <ListCard>
                <SwitchRow title="Anonymous usage statistics" subtitle="Which screens are used. No hosts, IPs, usernames or commands." value={analytics} onValueChange={setAnalytics} />
                <SwitchRow title="Crash reports" subtitle="Stack traces when the app crashes." value={crash} onValueChange={setCrash} />
              </ListCard>
            </View>
            <Muted style={{ fontSize: 12 }}>Uses Google Firebase. You can change this anytime in Settings → Privacy. The F-Droid build contains no tracking code at all.</Muted>
            <View style={{ flexDirection: 'row', gap: spacing.md, marginTop: spacing.xl }}>
              <Button variant="secondary" title="No thanks" style={{ flex: 1 }} onPress={() => save(false, false)} />
              <Button title="Save" style={{ flex: 1 }} onPress={() => save(analytics, crash)} />
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
