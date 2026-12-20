import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as Crypto from 'expo-crypto';
import * as Linking from 'expo-linking';
import { Stack } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';

import { Text } from '../../../components/Text';

import { actionSheet, confirm, toast } from '../../../components/dialogs';
import { Badge, Body, Button, Card, ErrorBanner, Field, IconButton, InfoBanner, ListCard, ListItem, Loading, Muted, Row, Screen, SectionLabel, Segmented, SwitchRow } from '../../../components/ui';
import { useAction, useCurrentDevice, useRemote } from '../../../lib/hooks';
import {
  AlertConfig,
  AlertMetric,
  AlertRule,
  clearAlertHistory,
  DEFAULT_ALERT_CONFIG,
  disableAlerts,
  getAlertStatus,
  hasChannel,
  installAlerts,
  METRICS,
  randomTopic,
  runAlertCheck,
  sanitizeName,
  sendTestAlert,
  validateConfig,
} from '../../../lib/pi/alerts';
import { getPushToken, pushAvailable } from '../../../lib/flavor/push';
import { radius, spacing, type, useTheme } from '../../../theme';

function ago(ts: number | null) {
  if (!ts) return 'never';
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 90) return `${s}s ago`;
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 172800) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

const newRuleId = () => `r${Crypto.randomUUID().replace(/-/g, '').slice(0, 8)}`;

export default function AlertsScreen() {
  const t = useTheme();
  const { device } = useCurrentDevice();
  const status = useRemote(getAlertStatus, [], { intervalMs: 30000 });
  const { busy, run } = useAction();
  const [draft, setDraft] = useState<AlertConfig | null>(null);
  const [saved, setSaved] = useState<string>('');
  const [editingRule, setEditingRule] = useState<AlertRule | null>(null);

  // Initialise the editable draft from the Pi's stored config once.
  useEffect(() => {
    if (status.data && draft === null) {
      const cfg = status.data.config ?? DEFAULT_ALERT_CONFIG;
      setDraft(cfg);
      setSaved(status.data.config ? JSON.stringify(cfg) : '');
    }
  }, [status.data, draft]);

  const dirty = draft !== null && JSON.stringify(draft) !== saved;
  const s = status.data;
  const stale = s?.installed && s.lastRun !== null && Date.now() - s.lastRun > 3 * 60_000;
  const firingIds = useMemo(() => new Set(s?.firing.map((f) => f.ruleId)), [s]);

  if (!draft || !s) {
    return (
      <Screen title="Alerts" titleMuted="while you sleep">
        <Stack.Screen options={{ title: '' }} />
        <ErrorBanner error={status.error} onRetry={status.refresh} />
        {!status.error && <Loading label="Loading alert status…" />}
      </Screen>
    );
  }

  const update = (patch: Partial<AlertConfig>) => setDraft({ ...draft, ...patch });
  const setChannels = (patch: Partial<AlertConfig['channels']>) => update({ channels: { ...draft.channels, ...patch } });

  const apply = async () => {
    const err = validateConfig(draft);
    if (err) return toast(err, 'error');
    if (!hasChannel(draft) && !(await confirm({ title: 'No notification channel', message: 'Alerts will be recorded in the history on the Pi, but nothing will notify your phone. Continue?', confirmText: 'Continue' }))) return;
    const r = await run('apply', (c) => installAlerts(c, draft, device?.name ?? 'Raspberry Pi'), 'Alerts saved and monitoring enabled');
    if (r !== undefined) {
      setSaved(JSON.stringify(draft));
      status.refresh();
    }
  };

  const disable = async () => {
    if (!(await confirm({ title: 'Turn off monitoring?', message: 'Removes the cron entry. Your rules and history are kept on the Pi.', destructive: true, confirmText: 'Turn off' }))) return;
    await run('disable', disableAlerts, 'Monitoring turned off');
    status.refresh();
  };

  const saveRule = (r: AlertRule) => {
    const rule = { ...r, name: sanitizeName(r.name) };
    const exists = draft.rules.some((x) => x.id === r.id);
    update({ rules: exists ? draft.rules.map((x) => (x.id === r.id ? rule : x)) : [...draft.rules, rule] });
    setEditingRule(null);
  };

  const ruleMenu = (r: AlertRule) =>
    actionSheet(
      [
        { label: 'Edit', icon: 'create-outline', onPress: () => setEditingRule(r) },
        { label: 'Duplicate', icon: 'copy-outline', onPress: () => setEditingRule({ ...r, id: newRuleId(), name: `${r.name} copy` }) },
        { label: 'Delete', icon: 'trash-outline', destructive: true, onPress: () => update({ rules: draft.rules.filter((x) => x.id !== r.id) }) },
      ],
      r.name
    );

  const pushTargets = draft.channels.push?.targets ?? [];
  const thisPhone = pushTargets.find((x) => x.deviceId === device?.id);
  const setPushTargets = (targets: typeof pushTargets) => setChannels({ push: targets.length ? { targets } : undefined });
  const togglePhone = async (on: boolean) => {
    if (!device) return;
    if (!on) return setPushTargets(pushTargets.filter((x) => x.deviceId !== device.id));
    const token = await run('push', async () => getPushToken());
    if (!token) return;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Device = require('expo-device') as typeof import('expo-device');
    const label = Device.deviceName || Device.modelName || 'Phone';
    setPushTargets([...pushTargets.filter((x) => x.deviceId !== device.id && x.token !== token), { token, deviceId: device.id, label, addedAt: Date.now() }]);
    toast('This phone will be notified — tap Apply to save', 'success');
  };

  const ntfy = draft.channels.ntfy;
  const tg = draft.channels.telegram;
  const hook = draft.channels.webhook;

  return (
    <Screen title="Alerts" titleMuted="while you sleep" refreshing={status.refreshing} onRefresh={status.refresh}>
      <Stack.Screen options={{ title: '', headerRight: () => (dirty ? <Button small title="Apply" loading={busy === 'apply'} onPress={apply} /> : null) }} />

      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <Row>
            <Ionicons name={s.installed ? 'shield-checkmark' : 'shield-outline'} size={24} color={s.installed ? (stale ? t.warning : t.success) : t.textFaint} />
            <View>
              <Body style={{ fontWeight: '700' }}>{s.installed ? (stale ? 'Monitoring stalled' : 'Monitoring active') : 'Monitoring off'}</Body>
              <Muted style={{ fontSize: 12 }}>{s.installed ? `Checks every minute on the Pi · last ${ago(s.lastRun)}` : 'Runs on the Pi via cron — works while your phone is off'}</Muted>
            </View>
          </Row>
        </Row>
        {stale && <Muted style={{ color: t.warning, marginTop: 8 }}>No check in the last 3 minutes. Is the cron service running? (Scheduled jobs screen shows its status.)</Muted>}
        {!s.curl && <Muted style={{ color: t.danger, marginTop: 8 }}>curl is missing on the Pi — notifications can't be sent. Install it: sudo apt install curl</Muted>}
        <Row style={{ marginTop: spacing.md, flexWrap: 'wrap' }}>
          {s.installed ? (
            <>
              <Button small icon="save-outline" title={dirty ? 'Apply changes' : 'Re-apply'} loading={busy === 'apply'} onPress={apply} />
              <Button small variant="secondary" icon="paper-plane-outline" title="Send test" loading={busy === 'test'} onPress={() => run('test', sendTestAlert).then((m) => m && toast(m, 'success'))} />
              <Button small variant="secondary" icon="refresh" title="Check now" loading={busy === 'check'} onPress={() => run('check', runAlertCheck).then(() => status.refresh())} />
              <Button small variant="ghost" title="Turn off" onPress={disable} />
            </>
          ) : (
            <Button icon="power" title="Enable monitoring" loading={busy === 'apply'} onPress={apply} />
          )}
        </Row>
      </Card>

      {s.firing.length > 0 && (
        <>
          <SectionLabel>Active alerts</SectionLabel>
          {s.firing.map((f) => {
            const rule = draft.rules.find((r) => r.id === f.ruleId);
            return (
              <InfoBanner key={f.ruleId} color={t.danger} icon="flame">
                {rule?.name ?? f.ruleId}: {f.value}
                {rule ? METRICS[rule.metric].unit : ''} · since {ago(f.since)}
              </InfoBanner>
            );
          })}
        </>
      )}

      <SectionLabel right={<IconButton icon="add" onPress={() => setEditingRule({ id: newRuleId(), name: 'New alert', metric: 'cpu', op: '>', threshold: METRICS.cpu.defaultThreshold, forMinutes: 5, enabled: true })} accessibilityLabel="Add rule" />}>Rules</SectionLabel>
      <ListCard>
        {draft.rules.map((r) => {
          const m = METRICS[r.metric];
          const current = s.values[r.id];
          return (
            <ListItem
              key={r.id}
              icon={firingIds.has(r.id) ? 'flame' : 'pulse'}
              iconColor={firingIds.has(r.id) ? t.danger : r.enabled ? t.success : t.textFaint}
              title={r.name}
              subtitle={`${m.label} ${r.op} ${r.threshold}${m.unit}${r.forMinutes ? ` for ${r.forMinutes} min` : ''}${current ? ` · now ${current}${m.unit}` : ''}`}
              onPress={() => setEditingRule(r)}
              onLongPress={() => ruleMenu(r)}
              right={<Switch value={r.enabled} onValueChange={(v) => update({ rules: draft.rules.map((x) => (x.id === r.id ? { ...x, enabled: v } : x)) })} trackColor={{ true: t.success, false: t.border }} thumbColor={r.enabled ? t.primaryText : t.textMuted} />}
            />
          );
        })}
      </ListCard>
      {editingRule && <RuleEditor rule={editingRule} onCancel={() => setEditingRule(null)} onSave={saveRule} />}

      <SectionLabel>Notify me via</SectionLabel>
      {pushAvailable() && (
        <Card style={{ marginBottom: spacing.sm, borderColor: thisPhone ? t.primary : t.border }}>
          <ChannelHeader icon="phone-portrait" title="This phone" subtitle="Native OpenPi Manager notifications — nothing else to install" enabled={!!thisPhone} onToggle={togglePhone} />
          {pushTargets.length > 0 && (
            <View style={{ marginTop: spacing.sm }}>
              {pushTargets.map((x) => (
                <Row key={x.token} style={{ justifyContent: 'space-between', paddingVertical: 4 }}>
                  <Muted style={{ flex: 1 }}>
                    📱 {x.label}
                    {x.deviceId === device?.id ? ' (this phone)' : ''} · added {new Date(x.addedAt).toLocaleDateString()}
                  </Muted>
                  <IconButton icon="close-circle-outline" size={18} color={t.textFaint} onPress={() => setPushTargets(pushTargets.filter((y) => y.token !== x.token))} accessibilityLabel={`Remove ${x.label}`} />
                </Row>
              ))}
            </View>
          )}
          {busy === 'push' && <Muted style={{ marginTop: 6 }}>Requesting permission…</Muted>}
        </Card>
      )}
      <Card>
        <ChannelHeader icon="notifications" title="ntfy" subtitle={pushAvailable() ? 'Alternative: free open-source push app, no Google services' : 'Free, open-source push app (Android/iOS, F-Droid). No account needed.'} enabled={!!ntfy} onToggle={(v) => setChannels({ ntfy: v ? { server: 'https://ntfy.sh', topic: randomTopic() } : undefined })} />
        {ntfy && (
          <View style={{ marginTop: spacing.md }}>
            <Field label="Topic" value={ntfy.topic} onChangeText={(topic) => setChannels({ ntfy: { ...ntfy, topic } })} hint="Anyone who knows the topic can read it — keep the random name." />
            <Field label="Server" value={ntfy.server} onChangeText={(server) => setChannels({ ntfy: { ...ntfy, server } })} keyboardType="url" />
            <Field label="Access token (optional)" value={ntfy.token ?? ''} onChangeText={(token) => setChannels({ ntfy: { ...ntfy, token: token || undefined } })} secureTextEntry hint="Only for self-hosted servers with auth." />
            <Row style={{ flexWrap: 'wrap' }}>
              <Button small variant="secondary" icon="copy-outline" title="Copy topic" onPress={() => Clipboard.setStringAsync(ntfy.topic).then(() => toast('Topic copied'))} />
              <Button small variant="secondary" icon="open-outline" title="Subscribe" onPress={() => Linking.openURL(`${ntfy.server.replace(/\/+$/, '')}/${ntfy.topic}`)} />
            </Row>
            <Muted style={{ fontSize: 12, marginTop: 8 }}>Install the ntfy app, tap + and subscribe to this topic. Then Apply and Send test.</Muted>
          </View>
        )}
      </Card>
      <Card style={{ marginTop: spacing.sm }}>
        <ChannelHeader icon="paper-plane" title="Telegram" subtitle="Messages from your own bot" enabled={!!tg} onToggle={(v) => setChannels({ telegram: v ? { botToken: '', chatId: '' } : undefined })} />
        {tg && (
          <View style={{ marginTop: spacing.md }}>
            <Field label="Bot token" value={tg.botToken} onChangeText={(botToken) => setChannels({ telegram: { ...tg, botToken: botToken.trim() } })} secureTextEntry placeholder="123456789:AA…" hint="Create one with @BotFather." />
            <Field label="Chat ID" value={tg.chatId} onChangeText={(chatId) => setChannels({ telegram: { ...tg, chatId: chatId.trim() } })} keyboardType="numbers-and-punctuation" hint="Message your bot, then get the id from @userinfobot." />
          </View>
        )}
      </Card>
      <Card style={{ marginTop: spacing.sm }}>
        <ChannelHeader icon="git-merge" title="Webhook" subtitle="Discord, Slack, Home Assistant, n8n…" enabled={!!hook} onToggle={(v) => setChannels({ webhook: v ? { url: '', format: 'discord' } : undefined })} />
        {hook && (
          <View style={{ marginTop: spacing.md }}>
            <Field label="URL" value={hook.url} onChangeText={(url) => setChannels({ webhook: { ...hook, url: url.trim() } })} keyboardType="url" placeholder="https://discord.com/api/webhooks/…" />
            <Segmented
              value={hook.format}
              onChange={(format) => setChannels({ webhook: { ...hook, format } })}
              options={[
                { value: 'discord', label: 'Discord' },
                { value: 'slack', label: 'Slack' },
                { value: 'generic', label: 'JSON' },
              ]}
            />
            {hook.format === 'generic' && <Muted style={{ fontSize: 12, marginTop: 6 }}>POSTs {'{"title","message","host","priority"}'}</Muted>}
          </View>
        )}
      </Card>

      <SectionLabel>Options</SectionLabel>
      <ListCard>
        <SwitchRow title="Notify when resolved" subtitle="Send a message when a metric is back to normal" value={draft.notifyRecovery} onValueChange={(notifyRecovery) => update({ notifyRecovery })} />
      </ListCard>
      <Text style={{ ...type.silk, color: t.textMuted, fontFamily: t.mono, textTransform: 'uppercase', marginTop: spacing.md, marginBottom: 6 }}>Remind while still firing</Text>
      <Segmented
        value={String(draft.repeatMinutes) as '0' | '30' | '60' | '240'}
        onChange={(v) => update({ repeatMinutes: Number(v) })}
        options={[
          { value: '0', label: 'Never' },
          { value: '30', label: '30 min' },
          { value: '60', label: '1 h' },
          { value: '240', label: '4 h' },
        ]}
      />

      {dirty && (
        <Button title="Apply changes to the Pi" icon="cloud-upload-outline" loading={busy === 'apply'} onPress={apply} style={{ marginTop: spacing.xl }} />
      )}

      <SectionLabel right={s.history.length ? <Button small variant="ghost" title="Clear" onPress={() => run('clear', clearAlertHistory).then(() => status.refresh())} /> : undefined}>History</SectionLabel>
      {s.history.length === 0 ? (
        <Muted>No alerts yet.</Muted>
      ) : (
        <ListCard>
          {s.history.slice(0, 50).map((e, i) => (
            <ListItem
              key={`${e.at}-${i}`}
              icon={e.state === 'RESOLVED' ? 'checkmark-circle' : e.state === 'REMINDER' ? 'time' : e.state === 'ALERT' ? 'flame' : 'notifications'}
              iconColor={e.state === 'RESOLVED' ? t.success : e.state === 'ALERT' ? t.danger : t.warning}
              title={`${e.name}${e.value ? ` · ${e.value}` : ''}`}
              subtitle={`${e.state.toLowerCase()} · ${new Date(e.at).toLocaleString()}`}
            />
          ))}
        </ListCard>
      )}
      <Muted style={{ marginTop: spacing.lg, fontSize: 12 }}>
        How it works: OpenPi Manager installs a small shell script (~/.local/share/pi-manager/alerts.sh) and a cron entry. The Pi checks itself every minute and sends notifications directly — no cloud service of ours involved.
      </Muted>
    </Screen>
  );
}

function ChannelHeader({ icon, title, subtitle, enabled, onToggle }: { icon: React.ComponentProps<typeof Ionicons>['name']; title: string; subtitle: string; enabled: boolean; onToggle: (v: boolean) => void }) {
  const t = useTheme();
  return (
    <Row>
      <Ionicons name={icon} size={22} color={enabled ? t.success : t.textFaint} />
      <View style={{ flex: 1 }}>
        <Body style={{ fontWeight: '600' }}>{title}</Body>
        <Muted style={{ fontSize: 12 }}>{subtitle}</Muted>
      </View>
      <Switch value={enabled} onValueChange={onToggle} trackColor={{ true: t.success, false: t.border }} thumbColor={enabled ? t.primaryText : t.textMuted} />
    </Row>
  );
}

function RuleEditor({ rule, onCancel, onSave }: { rule: AlertRule; onCancel: () => void; onSave: (r: AlertRule) => void }) {
  const t = useTheme();
  const [r, setR] = useState(rule);
  const [threshold, setThreshold] = useState(String(rule.threshold));
  const [forMin, setForMin] = useState(String(rule.forMinutes));
  const m = METRICS[r.metric];
  return (
    <Card style={{ marginTop: spacing.md, borderColor: t.primary }}>
      <Field label="Name" value={r.name} onChangeText={(name) => setR({ ...r, name })} autoCapitalize="sentences" />
      <Text style={{ ...type.silk, color: t.textMuted, fontFamily: t.mono, textTransform: 'uppercase', marginBottom: 6 }}>Metric</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: spacing.md }}>
        {(Object.keys(METRICS) as AlertMetric[]).map((k) => (
          <Pressable
            key={k}
            onPress={() => {
              setR({ ...r, metric: k });
              setThreshold(String(METRICS[k].defaultThreshold));
            }}
            style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.sm, backgroundColor: r.metric === k ? t.ink : t.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: r.metric === k ? t.ink : t.border }}
          >
            <Text style={{ color: r.metric === k ? t.inkText : t.text, fontSize: 13 }}>{METRICS[k].label}</Text>
          </Pressable>
        ))}
      </View>
      <Muted style={{ fontSize: 12, marginBottom: spacing.md }}>{m.hint}</Muted>
      <Row style={{ alignItems: 'flex-start' }}>
        <View style={{ width: 110 }}>
          <Segmented
            value={r.op}
            onChange={(op) => setR({ ...r, op })}
            options={[
              { value: '>', label: 'above' },
              { value: '<', label: 'below' },
            ]}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Field value={threshold} onChangeText={setThreshold} keyboardType="decimal-pad" placeholder={String(m.defaultThreshold)} hint={m.unit ? `in ${m.unit}` : undefined} />
        </View>
      </Row>
      <Field label="For at least (minutes)" value={forMin} onChangeText={setForMin} keyboardType="number-pad" hint="0 = alert on the first check. Higher values ignore short spikes." />
      <Row>
        <Button variant="secondary" title="Cancel" style={{ flex: 1 }} onPress={onCancel} />
        <Button
          title="Done"
          style={{ flex: 1 }}
          onPress={() => {
            const th = Number(threshold.replace(',', '.'));
            const fm = Number(forMin);
            if (!Number.isFinite(th)) return toast('Threshold must be a number', 'error');
            if (!Number.isInteger(fm) || fm < 0) return toast('Minutes must be a whole number', 'error');
            onSave({ ...r, threshold: th, forMinutes: fm });
          }}
        />
      </Row>
      <Badge label="Tap Apply to send changes to the Pi" color={t.info} />
    </Card>
  );
}
