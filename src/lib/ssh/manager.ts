import { create } from 'zustand';

import { secrets } from '../store/secrets';
import type { Device } from '../types';
import { useAppStore } from '../store/appStore';
import { Connection } from './connection';
import { DEMO_PROFILES, DemoTransport } from './demoTransport';
import { confirm } from '../../components/dialogs';
import { HostKeyInfo, hostKeys, NativeTransport } from './nativeTransport';
import type { Credentials } from './transport';

export type ConnStatus = 'idle' | 'connecting' | 'connected' | 'error';

interface ConnState {
  status: Record<string, ConnStatus>;
  errors: Record<string, string | undefined>;
  set(id: string, status: ConnStatus, error?: string): void;
}

export const useConnStore = create<ConnState>((set) => ({
  status: {},
  errors: {},
  set: (id, status, error) =>
    set((s) => ({ status: { ...s.status, [id]: status }, errors: { ...s.errors, [id]: error } })),
}));

const pool = new Map<string, Connection>();
const pending = new Map<string, Promise<Connection>>();

export async function credentialsFor(device: Device): Promise<Credentials> {
  const base = { host: device.host.trim(), port: device.port || 22, username: device.username, hostKeyFingerprint: device.hostKey?.fingerprint };
  if (device.authMethod === 'key' && device.keyId) {
    const privateKey = await secrets.getPrivateKey(device.keyId);
    if (!privateKey) throw new Error('The SSH key for this device is missing. Edit the device and pick a key.');
    const passphrase = (await secrets.getPassphrase(device.keyId)) ?? undefined;
    return { ...base, privateKey, passphrase };
  }
  return { ...base, password: (await secrets.getDevicePassword(device.id)) ?? '' };
}

function buildConnection(device: Device, creds: Credentials | null): Connection {
  const transport = device.demo ? new DemoTransport(DEMO_PROFILES[device.id] ?? DEMO_PROFILES.demo) : new NativeTransport(creds!);
  return new Connection(transport, async () => {
    if (!device.sudoWithPassword) return null;
    return secrets.getDevicePassword(device.id);
  });
}

/** Get (or open) the shared connection for a device. */
export async function getConnection(device: Device): Promise<Connection> {
  const existing = pool.get(device.id);
  if (existing) return existing;
  const inflight = pending.get(device.id);
  if (inflight) return inflight;

  const store = useConnStore.getState();
  store.set(device.id, 'connecting');
  const p = (async () => {
    if (!device.demo) device = await ensureTrustedHostKey(device);
    const creds = device.demo ? null : await credentialsFor(device);
    const conn = buildConnection(device, creds);
    await conn.connect();
    pool.set(device.id, conn);
    useConnStore.getState().set(device.id, 'connected');
    useAppStore.getState().markSeen(device.id);
    return conn;
  })();
  pending.set(device.id, p);
  try {
    return await p;
  } catch (e) {
    useConnStore.getState().set(device.id, 'error', e instanceof Error ? e.message : String(e));
    throw e;
  } finally {
    pending.delete(device.id);
  }
}

/** Drop a connection (e.g. after network errors, reboot, or credential changes). */
export function disconnect(deviceId: string) {
  const c = pool.get(deviceId);
  pool.delete(deviceId);
  c?.close();
  useConnStore.getState().set(deviceId, 'idle');
}

export function disconnectAll() {
  for (const id of [...pool.keys()]) disconnect(id);
}

/** Devices whose host key still needs confirming (only where pinning is supported). */
export function needsHostKeyTrust(device: Device): boolean {
  return !device.demo && !device.hostKey && hostKeys.supported();
}

export function formatFingerprint(k: HostKeyInfo) {
  return `${k.type} ${k.fingerprint}`;
}

/**
 * Trust on first use, like OpenSSH: show the fingerprint and ask before any
 * credentials are sent. Later connections are verified against it natively.
 */
async function ensureTrustedHostKey(device: Device): Promise<Device> {
  if (!needsHostKeyTrust(device)) return device;
  const key = await hostKeys.probe(device.host.trim(), device.port || 22);
  const ok = await confirm({
    title: `Trust ${device.name}?`,
    message: `First connection to ${device.host}. Its SSH fingerprint is:\n\n${formatFingerprint(key)}\n\nTo verify, run on the Pi:\nssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`,
    confirmText: 'Trust & connect',
  });
  if (!ok) throw new Error('Connection cancelled: host key not trusted.');
  const hostKey = { ...key, trustedAt: Date.now() };
  await useAppStore.getState().updateDevice(device.id, { hostKey });
  return { ...device, hostKey };
}

export async function probeHostKey(host: string, port: number): Promise<HostKeyInfo | null> {
  return hostKeys.supported() ? hostKeys.probe(host, port) : null;
}

/** Test credentials without keeping the connection. */
export async function testConnection(device: Device, creds: Credentials): Promise<{ model: string; hostKey: HostKeyInfo | null }> {
  // Without a pinned key, read it first so the user can see (and we can save) it.
  const hostKey = device.demo ? null : creds.hostKeyFingerprint ? null : await probeHostKey(creds.host, creds.port);
  const conn = buildConnection(device, { ...creds, hostKeyFingerprint: creds.hostKeyFingerprint ?? hostKey?.fingerprint });
  try {
    await conn.connect();
    const model = await conn.text("tr -d '\\0' </proc/device-tree/model 2>/dev/null || uname -sm", { tag: 'system.model' });
    return { model, hostKey };
  } finally {
    conn.close();
  }
}

const NETWORK_ERROR = /not connected|session is down|socket|closed|broken pipe|channel|eof|reset|timed out/i;

export function isConnectionError(e: unknown): boolean {
  return e instanceof Error && NETWORK_ERROR.test(e.message);
}
