import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/**
 * Secrets (passwords, private keys, passphrases) live only in the platform
 * keychain/keystore — never in AsyncStorage. Web has no secure storage, so we
 * fall back to memory (web is only used for UI development / demo mode).
 */
const memory = new Map<string, string>();
const isWeb = Platform.OS === 'web';

async function get(key: string): Promise<string | null> {
  if (isWeb) return memory.get(key) ?? null;
  return SecureStore.getItemAsync(key);
}

async function set(key: string, value: string): Promise<void> {
  if (isWeb) {
    memory.set(key, value);
    return;
  }
  await SecureStore.setItemAsync(key, value, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}

async function remove(key: string): Promise<void> {
  if (isWeb) {
    memory.delete(key);
    return;
  }
  await SecureStore.deleteItemAsync(key);
}

// SecureStore keys may only contain [A-Za-z0-9._-].
const devicePasswordKey = (id: string) => `pim.device.${id}.password`;
const privateKeyKey = (id: string) => `pim.key.${id}.private`;
const passphraseKey = (id: string) => `pim.key.${id}.passphrase`;

/**
 * iOS SecureStore warns for values above ~2KB. RSA-4096 private keys are ~3.3KB,
 * so long values are split into chunks.
 */
const CHUNK = 1800;

async function setLong(key: string, value: string) {
  const parts = Math.ceil(value.length / CHUNK) || 1;
  await set(`${key}.n`, String(parts));
  for (let i = 0; i < parts; i++) await set(`${key}.${i}`, value.slice(i * CHUNK, (i + 1) * CHUNK));
}

async function getLong(key: string): Promise<string | null> {
  const n = await get(`${key}.n`);
  if (!n) return null;
  let out = '';
  for (let i = 0; i < Number(n); i++) out += (await get(`${key}.${i}`)) ?? '';
  return out;
}

async function removeLong(key: string) {
  const n = await get(`${key}.n`);
  if (n) for (let i = 0; i < Number(n); i++) await remove(`${key}.${i}`);
  await remove(`${key}.n`);
}

export const secrets = {
  getDevicePassword: (id: string) => get(devicePasswordKey(id)),
  setDevicePassword: (id: string, pw: string) => set(devicePasswordKey(id), pw),
  deleteDevicePassword: (id: string) => remove(devicePasswordKey(id)),

  getPrivateKey: (id: string) => getLong(privateKeyKey(id)),
  setPrivateKey: (id: string, pem: string) => setLong(privateKeyKey(id), pem),
  getPassphrase: (id: string) => get(passphraseKey(id)),
  setPassphrase: (id: string, p: string) => set(passphraseKey(id), p),
  async deleteKey(id: string) {
    await removeLong(privateKeyKey(id));
    await remove(passphraseKey(id));
  },
};
