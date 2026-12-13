import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { toast, toastError } from '../components/dialogs';
import type { Connection } from './ssh/connection';
import { disconnect, getConnection, isConnectionError, useConnStore } from './ssh/manager';
import { useDevice } from './store/appStore';
import type { Device } from './types';

export function useDeviceId(): string {
  const { deviceId } = useLocalSearchParams<{ deviceId: string }>();
  return String(deviceId);
}

/** Current device from the route + its connection status. */
export function useCurrentDevice() {
  const id = useDeviceId();
  const device = useDevice(id);
  const status = useConnStore((s) => s.status[id] ?? 'idle');
  const error = useConnStore((s) => s.errors[id]);
  return { id, device, status, error };
}

/**
 * Run `fn(conn)` against the current device. If the SSH session dropped, the
 * connection is re-established once transparently.
 */
export async function withConnection<T>(device: Device, fn: (c: Connection) => Promise<T>): Promise<T> {
  const conn = await getConnection(device);
  try {
    return await fn(conn);
  } catch (e) {
    if (!isConnectionError(e)) throw e;
    disconnect(device.id);
    const fresh = await getConnection(device);
    return fn(fresh);
  }
}

interface RemoteState<T> {
  data: T | undefined;
  error: unknown;
  loading: boolean;
  refreshing: boolean;
  refresh: () => Promise<void>;
  setData: (updater: (prev: T | undefined) => T | undefined) => void;
}

/**
 * Load data from the Pi. Optionally re-polls while the screen is focused and
 * the app is in the foreground.
 */
export function useRemote<T>(
  fn: (c: Connection) => Promise<T>,
  deps: unknown[] = [],
  options: { intervalMs?: number; enabled?: boolean } = {}
): RemoteState<T> {
  const { device } = useCurrentDevice();
  const [data, setDataState] = useState<T>();
  const [error, setError] = useState<unknown>();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const inflight = useRef(false);
  const enabled = options.enabled ?? true;

  const load = useCallback(
    async (mode: 'initial' | 'refresh' | 'poll') => {
      if (!device || inflight.current) return;
      inflight.current = true;
      if (mode === 'refresh') setRefreshing(true);
      try {
        const result = await withConnection(device, (c) => fnRef.current(c));
        setDataState(result);
        setError(undefined);
      } catch (e) {
        setError(e);
      } finally {
        inflight.current = false;
        setLoading(false);
        setRefreshing(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [device?.id, device?.host, device?.username, ...deps]
  );

  useEffect(() => {
    if (!enabled) return;
    setLoading(true);
    load('initial');
  }, [load, enabled]);

  useFocusEffect(
    useCallback(() => {
      if (!options.intervalMs || !enabled) return;
      let active = AppState.currentState === 'active';
      const sub = AppState.addEventListener('change', (s) => (active = s === 'active'));
      const timer = setInterval(() => active && load('poll'), options.intervalMs);
      return () => {
        clearInterval(timer);
        sub.remove();
      };
    }, [load, options.intervalMs, enabled])
  );

  return {
    data,
    error,
    loading,
    refreshing,
    refresh: () => load('refresh'),
    setData: (u) => setDataState((p) => u(p)),
  };
}

/** Wrap an action: shows a spinner key while running, toasts success or error. */
export function useAction() {
  const { device } = useCurrentDevice();
  const [busy, setBusy] = useState<string | null>(null);
  const run = useCallback(
    async <T>(key: string, fn: (c: Connection) => Promise<T>, successMessage?: string): Promise<T | undefined> => {
      if (!device) return;
      setBusy(key);
      try {
        const r = await withConnection(device, fn);
        if (successMessage) toast(successMessage, 'success');
        return r;
      } catch (e) {
        toastError(e);
        return undefined;
      } finally {
        setBusy(null);
      }
    },
    [device]
  );
  return { busy, run };
}
