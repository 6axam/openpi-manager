import { router, Stack } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';

import { Text } from '../../../components/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { actionSheet, confirm, toast, toastError } from '../../../components/dialogs';
import { Badge, Body, Button, Card, EmptyState, ErrorBanner, Field, IconButton, InfoBanner, ListCard, ListItem, Loading, Mono, Muted, Row, Screen, SectionLabel, Segmented, SwitchRow } from '../../../components/ui';
import { useCurrentDevice, useRemote, withConnection } from '../../../lib/hooks';
import {
  cronServiceActive,
  CronJob,
  CronLine,
  CronScope,
  describeSchedule,
  listSystemCron,
  listTimers,
  nextRuns,
  parseCrontab,
  readCrontab,
  SCHEDULE_PRESETS,
  serializeCrontab,
  validateSchedule,
  withLog,
  writeCrontab,
} from '../../../lib/pi/cron';
import { startTask } from '../../../lib/tasks';
import { radius, spacing, type, useTheme } from '../../../theme';

type Tab = CronScope | 'system';

function formatNext(d?: Date) {
  if (!d) return '—';
  const diff = d.getTime() - Date.now();
  const mins = Math.round(diff / 60000);
  const rel = mins < 60 ? `in ${mins} min` : mins < 1440 ? `in ${Math.round(mins / 60)} h` : `in ${Math.round(mins / 1440)} d`;
  return `${d.toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })} (${rel})`;
}

export default function CronScreen() {
  const t = useTheme();
  const { id, device } = useCurrentDevice();
  const [tab, setTab] = useState<Tab>('user');
  const [editing, setEditing] = useState<{ index: number | null; job: CronJob; addLog: boolean } | null>(null);
  const [saving, setSaving] = useState(false);
  const scope: CronScope = tab === 'root' ? 'root' : 'user';

  const crontab = useRemote((c) => readCrontab(c, scope), [scope], { enabled: tab !== 'system' });
  const service = useRemote(cronServiceActive);
  const system = useRemote(listSystemCron, [], { enabled: tab === 'system' });
  const timers = useRemote(listTimers, [], { enabled: tab === 'system' });

  const lines = useMemo(() => parseCrontab(crontab.data ?? ''), [crontab.data]);
  const jobs = lines.map((l, index) => ({ l, index })).filter((x): x is { l: CronJob; index: number } => x.l.kind === 'job');
  const envs = lines.filter((l): l is Extract<CronLine, { kind: 'env' }> => l.kind === 'env');

  const save = async (next: CronLine[], message: string) => {
    if (!device) return false;
    setSaving(true);
    try {
      await withConnection(device, (c) => writeCrontab(c, scope, serializeCrontab(next), crontab.data ?? ''));
      toast(message, 'success');
      await crontab.refresh();
      return true;
    } catch (e) {
      toastError(e);
      return false;
    } finally {
      setSaving(false);
    }
  };

  const toggle = (index: number, enabled: boolean) => {
    const next = lines.slice();
    next[index] = { ...(next[index] as CronJob), enabled };
    save(next, enabled ? 'Job enabled' : 'Job disabled');
  };

  const remove = async (index: number) => {
    const job = lines[index] as CronJob;
    if (!(await confirm({ title: 'Delete this job?', message: job.label ?? job.command, destructive: true, confirmText: 'Delete' }))) return;
    save(lines.filter((_, i) => i !== index), 'Job deleted');
  };

  const submit = async () => {
    if (!editing) return;
    const err = validateSchedule(editing.job.schedule);
    if (err) return toast(err, 'error');
    if (!editing.job.command.trim()) return toast('Enter a command', 'error');
    const job: CronJob = {
      ...editing.job,
      label: editing.job.label?.trim() || undefined,
      command: editing.addLog ? withLog(editing.job.command.trim(), editing.job.label || 'job') : editing.job.command.trim(),
    };
    const next = lines.slice();
    if (editing.index === null) next.push(job);
    else next[editing.index] = job;
    if (await save(next, editing.index === null ? 'Job added' : 'Job saved')) setEditing(null);
  };

  const runNow = (job: CronJob) =>
    startTask(id, { title: job.label ?? 'Cron job', command: job.command, sudo: scope === 'root', description: 'Running the job now (not via cron — environment may differ slightly).' });

  const jobMenu = (job: CronJob, index: number) =>
    actionSheet(
      [
        { label: 'Edit', icon: 'create-outline', onPress: () => setEditing({ index, job, addLog: false }) },
        { label: 'Run now', icon: 'play-outline', onPress: () => runNow(job) },
        { label: 'Duplicate', icon: 'copy-outline', onPress: () => setEditing({ index: null, job: { ...job, label: job.label ? `${job.label} (copy)` : undefined }, addLog: false }) },
        { label: 'Delete', icon: 'trash-outline', destructive: true, onPress: () => remove(index) },
      ],
      job.label ?? job.command
    );

  return (
    <Screen title="Scheduled" titleMuted="jobs"
      refreshing={crontab.refreshing || system.refreshing}
      onRefresh={() => (tab === 'system' ? (system.refresh(), timers.refresh()) : crontab.refresh())}
    >
      <Stack.Screen
        options={{
          title: '',
          headerRight: () =>
            tab === 'system' ? null : (
              <IconButton filled icon="add" onPress={() => setEditing({ index: null, job: { kind: 'job', schedule: '0 3 * * *', command: '', enabled: true }, addLog: true })} accessibilityLabel="Add job" />
            ),
        }}
      />
      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { value: 'user', label: `My jobs (${device?.username ?? 'user'})` },
          { value: 'root', label: 'Root' },
          { value: 'system', label: 'System' },
        ]}
      />
      <View style={{ height: spacing.md }} />
      {service.data === false && (
        <InfoBanner color={t.warning} icon="warning">
          The cron service isn't running, so jobs won't fire. Start it with: sudo systemctl enable --now cron
        </InfoBanner>
      )}

      {tab !== 'system' && (
        <>
          <ErrorBanner error={crontab.error} onRetry={crontab.refresh} />
          {crontab.loading && !crontab.data && crontab.data !== '' ? (
            <Loading />
          ) : jobs.length === 0 && !crontab.error ? (
            <EmptyState
              icon="calendar-outline"
              title="No scheduled jobs"
              message="Run scripts on a schedule — backups, sensor logging, cleanups, reboots."
              action={<Button title="Add a job" icon="add" onPress={() => setEditing({ index: null, job: { kind: 'job', schedule: '0 3 * * *', command: '', enabled: true }, addLog: true })} />}
            />
          ) : (
            jobs.map(({ l: job, index }) => {
              const next = job.enabled && job.schedule !== '@reboot' ? safeNext(job.schedule) : undefined;
              return (
                <Card key={index} style={{ marginBottom: spacing.sm, opacity: job.enabled ? 1 : 0.6 }} onPress={() => setEditing({ index, job, addLog: false })} onLongPress={() => jobMenu(job, index)}>
                  <Row style={{ alignItems: 'flex-start' }}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Body style={{ fontWeight: '600' }} numberOfLines={1}>
                        {job.label ?? job.command}
                      </Body>
                      <Text style={{ color: t.primary, fontSize: 13, marginTop: 3 }}>{describeSchedule(job.schedule)}</Text>
                      {job.label && (
                        <Mono numberOfLines={2} style={{ color: t.textMuted, marginTop: 4 }}>
                          {job.command}
                        </Mono>
                      )}
                      <Muted style={{ fontSize: 11, marginTop: 4 }}>
                        <Text style={{ fontFamily: t.mono }}>{job.schedule}</Text>
                        {job.enabled ? (job.schedule === '@reboot' ? ' · runs at boot' : ` · next ${formatNext(next)}`) : ' · disabled'}
                      </Muted>
                    </View>
                    <View style={{ alignItems: 'flex-end', gap: 4 }}>
                      <Switch value={job.enabled} disabled={saving} onValueChange={(v) => toggle(index, v)} trackColor={{ true: t.success, false: t.border }} thumbColor={job.enabled ? t.primaryText : t.textMuted} />
                      <IconButton icon="ellipsis-horizontal" size={18} color={t.textFaint} onPress={() => jobMenu(job, index)} accessibilityLabel="Job actions" />
                    </View>
                  </Row>
                </Card>
              );
            })
          )}
          {envs.length > 0 && (
            <>
              <SectionLabel>Environment</SectionLabel>
              <Card>
                {envs.map((e) => (
                  <Mono key={e.raw}>{e.raw}</Mono>
                ))}
              </Card>
            </>
          )}
          <Muted style={{ marginTop: spacing.md, fontSize: 12 }}>
            Times use the Pi's timezone. "Next run" is estimated with this phone's clock. Jobs run with a minimal environment — use full paths (e.g. /usr/bin/python3).
          </Muted>
        </>
      )}

      {tab === 'system' && (
        <>
          <SectionLabel>systemd timers</SectionLabel>
          <ErrorBanner error={timers.error} onRetry={timers.refresh} />
          {timers.loading && !timers.data ? (
            <Loading />
          ) : (
            <ListCard>
              {(timers.data ?? []).map((tm) => (
                <ListItem
                  key={tm.id}
                  icon="timer-outline"
                  iconColor={tm.active === 'active' ? t.success : t.textFaint}
                  title={tm.id.replace(/\.timer$/, '')}
                  subtitle={`${tm.description || tm.unit}\nnext: ${tm.next || '—'} · last: ${tm.last || 'never'}`}
                  chevron
                  onPress={() => router.push({ pathname: '/device/[deviceId]/service', params: { deviceId: id, unit: tm.unit || tm.id } })}
                />
              ))}
            </ListCard>
          )}
          <SectionLabel>/etc/crontab & /etc/cron.d</SectionLabel>
          <ErrorBanner error={system.error} onRetry={system.refresh} />
          {system.loading && !system.data ? (
            <Loading />
          ) : (system.data ?? []).length === 0 ? (
            <Muted>No system cron entries.</Muted>
          ) : (
            <ListCard>
              {(system.data ?? []).map((e, i) => (
                <ListItem key={i} icon="document-text-outline" iconColor={t.textMuted} title={`${describeSchedule(e.schedule)} · ${e.user}`} subtitle={`${e.command}\n${e.source}`} onPress={() => router.push({ pathname: '/device/[deviceId]/editor', params: { deviceId: id, path: e.source, sudo: '1' } })} />
              ))}
            </ListCard>
          )}
        </>
      )}

      {editing && <JobEditor value={editing} onChange={setEditing} onCancel={() => setEditing(null)} onSave={submit} saving={saving} isNew={editing.index === null} />}
    </Screen>
  );
}

function safeNext(schedule: string): Date | undefined {
  try {
    return nextRuns(schedule, 1)[0];
  } catch {
    return undefined;
  }
}

function JobEditor({
  value,
  onChange,
  onCancel,
  onSave,
  saving,
  isNew,
}: {
  value: { index: number | null; job: CronJob; addLog: boolean };
  onChange: (v: { index: number | null; job: CronJob; addLog: boolean }) => void;
  onCancel: () => void;
  onSave: () => void;
  saving: boolean;
  isNew: boolean;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { job } = value;
  const set = (patch: Partial<CronJob>) => onChange({ ...value, job: { ...job, ...patch } });
  const err = validateSchedule(job.schedule);
  const runs = !err && job.schedule !== '@reboot' ? safeRuns(job.schedule) : [];
  const percentWarning = /(^|[^\\])%/.test(job.command);

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onCancel}>
      <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Row style={{ justifyContent: 'space-between', padding: spacing.lg, paddingTop: Platform.OS === 'android' ? insets.top + spacing.md : spacing.lg, backgroundColor: t.surface, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }}>
          <Button small variant="ghost" title="Cancel" onPress={onCancel} />
          <Body style={{ fontWeight: '700' }}>{isNew ? 'New job' : 'Edit job'}</Body>
          <Button small title="Save" loading={saving} onPress={onSave} />
        </Row>
        <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
          <Field label="Name (optional)" value={job.label ?? ''} onChangeText={(label) => set({ label })} placeholder="Nightly backup" autoCapitalize="sentences" />
          <Text style={{ ...type.silk, color: t.textMuted, fontFamily: t.mono, textTransform: 'uppercase', marginBottom: 6 }}>When</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingBottom: spacing.sm }}>
            {SCHEDULE_PRESETS.map((p) => {
              const active = p.schedule === job.schedule;
              return (
                <Pressable
                  key={p.label}
                  onPress={() => set({ schedule: p.schedule })}
                  style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.sm, backgroundColor: active ? t.ink : t.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: active ? t.ink : t.border }}
                >
                  <Text style={{ color: active ? t.inkText : t.text, fontSize: 13 }}>{p.label}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
          <Field
            value={job.schedule}
            onChangeText={(schedule) => set({ schedule })}
            placeholder="minute hour day month weekday"
            style={{ fontFamily: t.mono }}
            hint="minute (0-59) · hour (0-23) · day of month (1-31) · month (1-12) · weekday (0-7, Sun=0) — e.g. */10 * * * *"
          />
          <Card style={{ marginBottom: spacing.md, paddingVertical: spacing.md }}>
            <Text style={{ color: err ? t.danger : t.primary, fontWeight: '600' }}>{err ? err : describeSchedule(job.schedule)}</Text>
            {runs.length > 0 && <Muted style={{ marginTop: 4, fontSize: 12 }}>Next: {runs.map((d) => d.toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })).join(' · ')}</Muted>}
          </Card>
          <Field label="Command" value={job.command} onChangeText={(command) => set({ command })} multiline placeholder="/usr/bin/python3 /home/pi/backup.py" />
          {percentWarning && (
            <InfoBanner color={t.warning} icon="warning">
              In crontab, an unescaped % means "newline". Write \% instead (e.g. date +\%F).
            </InfoBanner>
          )}
          <View style={{ marginHorizontal: -spacing.lg }}>
            <SwitchRow title="Enabled" value={job.enabled} onValueChange={(enabled) => set({ enabled })} />
            {isNew && <SwitchRow title="Log output to a file" subtitle="Appends stdout/stderr to ~/cron-<name>.log" value={value.addLog} onValueChange={(addLog) => onChange({ ...value, addLog })} />}
          </View>
          {!isNew && <Badge label={`crontab line #${(value.index ?? 0) + 1}`} />}
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function safeRuns(schedule: string): Date[] {
  try {
    return nextRuns(schedule, 3);
  } catch {
    return [];
  }
}
