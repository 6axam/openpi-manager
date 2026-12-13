import { router, Stack, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';

import { toast, toastError } from '../components/dialogs';
import { Button, Field, InfoBanner, ListCard, ListItem, Muted, Row, Screen, SectionLabel, Segmented, SwitchRow } from '../components/ui';
import { credentialsFor, disconnect, formatFingerprint, testConnection } from '../lib/ssh/manager';
import type { HostKeyInfo } from '../lib/ssh/nativeTransport';
import { DEVICE_COLORS, useAppStore } from '../lib/store/appStore';
import { secrets } from '../lib/store/secrets';
import type { AuthMethod, Device } from '../lib/types';
import { spacing, useTheme } from '../theme';

export default function DeviceForm() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const existing = useAppStore((s) => s.devices.find((d) => d.id === id));
  const keys = useAppStore((s) => s.keys);
  const { addDevice, updateDevice } = useAppStore.getState();

  const [name, setName] = useState(existing?.name ?? '');
  const [host, setHost] = useState(existing?.host ?? '');
  const [port, setPort] = useState(String(existing?.port ?? 22));
  const [username, setUsername] = useState(existing?.username ?? 'pi');
  const [authMethod, setAuthMethod] = useState<AuthMethod>(existing?.authMethod ?? 'password');
  const [password, setPassword] = useState('');
  const [keyId, setKeyId] = useState(existing?.keyId ?? keys[0]?.id);
  const [sudoWithPassword, setSudoWithPassword] = useState(existing?.sudoWithPassword ?? false);
  const [color, setColor] = useState(existing?.color ?? DEVICE_COLORS[useAppStore.getState().devices.length % DEVICE_COLORS.length]);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const [hostKey, setHostKey] = useState<Device['hostKey']>(existing?.hostKey);
  const [probedKey, setProbedKey] = useState<HostKeyInfo | null>(null);

  useEffect(() => {
    // A different host means a different key.
    setProbedKey(null);
    if (existing && (host.trim() !== existing.host || (Number(port) || 22) !== existing.port)) setHostKey(undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [host, port]);

  useEffect(() => {
    if (existing) secrets.getDevicePassword(existing.id).then((p) => p && setPassword(p));
  }, [existing]);

  const draft = (): Device => ({
    id: existing?.id ?? 'draft',
    createdAt: 0,
    name: name.trim() || host.trim(),
    host: host.trim(),
    port: Number(port) || 22,
    username: username.trim(),
    authMethod,
    keyId: authMethod === 'key' ? keyId : undefined,
    sudoWithPassword,
    color,
    demo: existing?.demo,
    hostKey: hostKey ?? (probedKey ? { ...probedKey, trustedAt: Date.now() } : undefined),
  });

  const validate = () => {
    if (existing?.demo) return null;
    if (!host.trim()) return 'Enter the IP address or hostname of your Pi';
    if (!username.trim()) return 'Enter a username';
    if (authMethod === 'key' && !keyId) return 'Pick an SSH key (or generate one in SSH Keys)';
    if (sudoWithPassword && !password) return 'A password is needed for sudo';
    return null;
  };

  const test = async () => {
    const err = validate();
    if (err) return toast(err, 'error');
    setTesting(true);
    setTestResult(null);
    try {
      const d = draft();
      const creds =
        d.authMethod === 'key'
          ? await credentialsFor(d)
          : { host: d.host, port: d.port, username: d.username, password, hostKeyFingerprint: d.hostKey?.fingerprint };
      const { model, hostKey: seen } = await testConnection(d, creds);
      if (seen) setProbedKey(seen);
      setTestResult({ ok: true, msg: `Connected — ${model || 'Linux device'}${seen ? `\nFingerprint: ${formatFingerprint(seen)}` : ''}` });
    } catch (e) {
      setTestResult({ ok: false, msg: e instanceof Error ? e.message : String(e) });
    } finally {
      setTesting(false);
    }
  };

  const save = async () => {
    const err = validate();
    if (err) return toast(err, 'error');
    setSaving(true);
    try {
      const d = draft();
      const { id: _id, createdAt: _c, ...rest } = d;
      // Keep the password if it's used for login or for sudo.
      const keepPassword = authMethod === 'password' || sudoWithPassword;
      if (existing) {
        await updateDevice(existing.id, rest, keepPassword ? password : '');
        disconnect(existing.id);
      } else {
        await addDevice(rest, keepPassword ? password : undefined);
      }
      router.back();
    } catch (e) {
      toastError(e);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen title={existing ? 'Edit' : 'Add a'} titleMuted={existing ? existing.name : 'new board'} subtitle={existing ? undefined : 'Connect to your Raspberry Pi over SSH.'}>
      <Stack.Screen options={{ title: '' }} />
      {existing?.demo && <InfoBanner>This is the simulated demo device. Only name and color can be changed.</InfoBanner>}

      <Field label="Name" value={name} onChangeText={setName} placeholder="Living room Pi" autoCapitalize="words" />
      {!existing?.demo && (
        <>
          <Row gap={spacing.md} style={{ alignItems: 'flex-start' }}>
            <View style={{ flex: 3 }}>
              <Field label="Host / IP address" value={host} onChangeText={setHost} placeholder="192.168.1.42 or raspberrypi.local" keyboardType="url" />
            </View>
            <View style={{ flex: 1 }}>
              <Field label="Port" value={port} onChangeText={setPort} keyboardType="number-pad" placeholder="22" />
            </View>
          </Row>
          <Field label="Username" value={username} onChangeText={setUsername} placeholder="pi" />

          <SectionLabel>Authentication</SectionLabel>
          <Segmented
            value={authMethod}
            onChange={setAuthMethod}
            options={[
              { value: 'password', label: 'Password' },
              { value: 'key', label: 'SSH key' },
            ]}
          />
          <View style={{ height: spacing.md }} />
          {authMethod === 'password' || sudoWithPassword ? (
            <Field
              label={authMethod === 'password' ? 'Password' : 'Password (for sudo)'}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              placeholder="••••••••"
              hint="Stored only in your phone's secure keychain."
            />
          ) : null}
          {authMethod === 'key' && (
            <>
              {keys.length === 0 ? (
                <InfoBanner>No SSH keys yet. Generate or import one first.</InfoBanner>
              ) : (
                <ListCard>
                  {keys.map((k) => (
                    <ListItem
                      key={k.id}
                      icon={keyId === k.id ? 'radio-button-on' : 'radio-button-off'}
                      iconColor={keyId === k.id ? t.primary : t.textFaint}
                      title={k.name}
                      subtitle={k.type.toUpperCase()}
                      onPress={() => setKeyId(k.id)}
                    />
                  ))}
                </ListCard>
              )}
              <Button title="Manage SSH keys" variant="ghost" icon="key-outline" onPress={() => router.push('/keys')} style={{ marginTop: 4 }} />
            </>
          )}

          <SectionLabel>Privileges</SectionLabel>
          <ListCard>
            <SwitchRow
              title="Use password for sudo"
              subtitle="Turn on if your user needs a password for sudo. Default Raspberry Pi OS users don't."
              value={sudoWithPassword}
              onValueChange={setSudoWithPassword}
            />
          </ListCard>
        </>
      )}

      {!existing?.demo && hostKey && (
        <>
          <SectionLabel>Host key</SectionLabel>
          <ListCard>
            <ListItem
              icon="finger-print"
              title="Trusted fingerprint"
              subtitle={`${formatFingerprint(hostKey)}\nTrusted ${new Date(hostKey.trustedAt).toLocaleDateString()}`}
              right={<Button small variant="secondary" title="Reset" onPress={() => setHostKey(undefined)} />}
            />
          </ListCard>
          <Muted style={{ marginTop: 6, fontSize: 12 }}>Reset only if you reinstalled the Pi's OS or regenerated its SSH keys.</Muted>
        </>
      )}

      <SectionLabel>Color</SectionLabel>
      <Row gap={10} style={{ flexWrap: 'wrap' }}>
        {DEVICE_COLORS.map((c) => (
          <Pressable
            key={c}
            accessibilityLabel={`Color ${c}`}
            onPress={() => setColor(c)}
            style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: c, borderWidth: 3, borderColor: color === c ? t.text : 'transparent' }}
          />
        ))}
      </Row>

      {testResult && (
        <View style={{ marginTop: spacing.lg }}>
          <InfoBanner color={testResult.ok ? t.success : t.danger} icon={testResult.ok ? 'checkmark-circle' : 'close-circle'}>
            {testResult.msg}
          </InfoBanner>
        </View>
      )}

      <View style={{ gap: spacing.md, marginTop: spacing.xl }}>
        {!existing?.demo && <Button title="Test connection" variant="secondary" icon="pulse" loading={testing} onPress={test} />}
        <Button title={existing ? 'Save changes' : 'Add device'} icon="checkmark" loading={saving} onPress={save} />
      </View>
      {!existing && (
        <Muted style={{ marginTop: spacing.lg, textAlign: 'center' }}>
          Tip: enable SSH with Raspberry Pi Imager (OS customisation) or `sudo raspi-config` → Interface Options.
        </Muted>
      )}
    </Screen>
  );
}
