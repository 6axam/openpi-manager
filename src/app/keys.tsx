import * as Clipboard from 'expo-clipboard';
import { Stack } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { View } from 'react-native';

import { actionSheet, confirm, toast, toastError } from '../components/dialogs';
import { Button, Card, EmptyState, Field, InfoBanner, ListCard, ListItem, Muted, Row, Screen, SectionLabel, Segmented } from '../components/ui';
import { withConnection } from '../lib/hooks';
import { installPublicKey } from '../lib/pi/config';
import { generateKeyPair, getKeyDetails, isNativeSshAvailable } from '../lib/ssh/nativeTransport';
import { useAppStore } from '../lib/store/appStore';
import type { SshKey } from '../lib/types';
import { spacing } from '../theme';

type KeyType = 'ed25519' | 'rsa' | 'ecdsa';

export default function KeysScreen() {
  const keys = useAppStore((s) => s.keys);
  const allDevices = useAppStore((s) => s.devices);
  const devices = useMemo(() => allDevices.filter((d) => !d.demo), [allDevices]);
  const { addKey, removeKey, updateDevice } = useAppStore.getState();
  const [mode, setMode] = useState<'none' | 'generate' | 'import'>('none');
  const [name, setName] = useState('OpenPi Manager key');
  const [type, setType] = useState<KeyType>('ed25519');
  const [pem, setPem] = useState('');
  const [pub, setPub] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [busy, setBusy] = useState(false);
  const native = isNativeSshAvailable();

  const generate = async () => {
    setBusy(true);
    try {
      const pair = await generateKeyPair(type, name);
      await addKey({ name, type, publicKey: (pair.publicKey ?? '').trim(), hasPassphrase: false }, pair.privateKey);
      toast('Key generated', 'success');
      setMode('none');
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  const importKey = async () => {
    if (!/BEGIN .*PRIVATE KEY/.test(pem)) return toast('Paste a private key in PEM / OpenSSH format', 'error');
    setBusy(true);
    try {
      let detected = 'key';
      try {
        detected = (await getKeyDetails(pem)).keyType;
      } catch {}
      await addKey({ name, type: detected, publicKey: pub.trim(), hasPassphrase: !!passphrase }, pem.trim() + '\n', passphrase || undefined);
      toast('Key imported', 'success');
      setMode('none');
      setPem('');
      setPub('');
      setPassphrase('');
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  const install = (k: SshKey) => {
    if (!k.publicKey) return toast('This key has no public key stored', 'error');
    if (!devices.length) return toast('Add a device first', 'error');
    actionSheet(
      devices.map((d) => ({
        label: d.name,
        icon: 'hardware-chip-outline' as const,
        onPress: async () => {
          try {
            await withConnection(d, (c) => installPublicKey(c, k.publicKey));
            if (await confirm({ title: 'Key installed', message: `Switch ${d.name} to log in with "${k.name}" instead of a password?`, confirmText: 'Use key' })) {
              await updateDevice(d.id, { authMethod: 'key', keyId: k.id });
            }
            toast(`Installed on ${d.name}`, 'success');
          } catch (e) {
            toastError(e);
          }
        },
      })),
      'Install public key on…'
    );
  };

  const menu = (k: SshKey) =>
    actionSheet(
      [
        { label: 'Copy public key', icon: 'copy-outline', onPress: () => Clipboard.setStringAsync(k.publicKey).then(() => toast('Public key copied')) },
        { label: 'Install on a device', icon: 'cloud-upload-outline', onPress: () => install(k) },
        {
          label: 'Delete key',
          icon: 'trash-outline',
          destructive: true,
          onPress: async () => {
            if (await confirm({ title: `Delete ${k.name}?`, message: 'Devices using this key will need another way to log in.', destructive: true, confirmText: 'Delete' })) removeKey(k.id);
          },
        },
      ],
      k.name
    );

  return (
    <Screen title="SSH" titleMuted="keys">
      <Stack.Screen options={{ title: '' }} />
      <InfoBanner>Private keys never leave this phone; they're stored in the secure keychain. Key login is more secure and faster than passwords.</InfoBanner>
      {keys.length === 0 && mode === 'none' ? (
        <EmptyState icon="key-outline" title="No keys yet" message="Generate a new key, then install it on your Pi with one tap." />
      ) : (
        <ListCard>
          {keys.map((k) => (
            <ListItem key={k.id} icon="key" title={k.name} subtitle={`${k.type.toUpperCase()} · ${k.publicKey.slice(0, 40)}…`} onPress={() => menu(k)} chevron />
          ))}
        </ListCard>
      )}

      {mode === 'none' && (
        <Row style={{ marginTop: spacing.lg }}>
          <Button style={{ flex: 1 }} icon="sparkles" title="Generate" disabled={!native} onPress={() => setMode('generate')} />
          <Button style={{ flex: 1 }} icon="download-outline" variant="secondary" title="Import" onPress={() => setMode('import')} />
        </Row>
      )}
      {!native && <Muted style={{ marginTop: spacing.sm }}>Key generation needs the native app build (not available in Expo Go / web).</Muted>}

      {mode === 'generate' && (
        <>
          <SectionLabel>Generate key</SectionLabel>
          <Card>
            <Field label="Name" value={name} onChangeText={setName} />
            <Segmented
              value={type}
              onChange={setType}
              options={[
                { value: 'ed25519', label: 'Ed25519' },
                { value: 'ecdsa', label: 'ECDSA' },
                { value: 'rsa', label: 'RSA 4096' },
              ]}
            />
            <Muted style={{ marginTop: 8 }}>Ed25519 is recommended: small, fast and secure.</Muted>
            <Row style={{ marginTop: spacing.lg }}>
              <Button variant="secondary" title="Cancel" style={{ flex: 1 }} onPress={() => setMode('none')} />
              <Button title="Generate" style={{ flex: 1 }} loading={busy} onPress={generate} />
            </Row>
          </Card>
        </>
      )}

      {mode === 'import' && (
        <>
          <SectionLabel>Import key</SectionLabel>
          <Card>
            <Field label="Name" value={name} onChangeText={setName} />
            <Field label="Private key" value={pem} onChangeText={setPem} multiline placeholder="-----BEGIN OPENSSH PRIVATE KEY-----" />
            <Field label="Public key (optional)" value={pub} onChangeText={setPub} multiline placeholder="ssh-ed25519 AAAA… user@host" hint="Needed to install the key on devices from the app." />
            <Field label="Passphrase (if any)" value={passphrase} onChangeText={setPassphrase} secureTextEntry />
            <View style={{ flexDirection: 'row', gap: spacing.md }}>
              <Button variant="secondary" title="Cancel" style={{ flex: 1 }} onPress={() => setMode('none')} />
              <Button title="Import" style={{ flex: 1 }} loading={busy} onPress={importKey} />
            </View>
          </Card>
        </>
      )}
    </Screen>
  );
}
