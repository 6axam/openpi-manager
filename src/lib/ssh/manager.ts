import { create } from 'zustand';

import { secrets } from '../store/secrets';
import type { Device } from '../types';
import { useAppStore } from '../store/appStore';
import { Connection } from './connection';
import { DemoTransport } from './demoTransport';
import { NativeTransport } from './nativeTransport';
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
  const base = { host: device.host.trim(), port: device.port || 22, username: device.username };
  if (device.authMethod === 'key' && device.keyId) {
    const privateKey = await secrets.getPrivateKey(device.keyId);
    if (!privateKey) throw new Error('The SSH key for this device is missing. Edit the device and pick a key.');
    const passphrase = (await secrets.getPassphrase(device.keyId)) ?? undefined;
    return { ...base, privateKey, passphrase };
  }
  return { ...base, password: (await secrets.getDevicePassword(device.id)) ?? '' };
}

function buildConnection(device: Device, creds: Credentials | null): Connection {
  const transport = device.demo ? new DemoTransport() : new NativeTransport(creds!);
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

/** Test credentials without keeping the connection. */
export async function testConnection(device: Device, creds: Credentials): Promise<string> {
  const conn = buildConnection(device, creds);
  try {
    await conn.connect();
    return await conn.text("tr -d '\\0' </proc/device-tree/model 2>/dev/null || uname -sm", { tag: 'system.model' });
  } finally {
    conn.close();
  }
}

const NETWORK_ERROR = /not connected|session is down|socket|closed|broken pipe|channel|eof|reset|timed out/i;

export function isConnectionError(e: unknown): boolean {
  return e instanceof Error && NETWORK_ERROR.test(e.message);
}
