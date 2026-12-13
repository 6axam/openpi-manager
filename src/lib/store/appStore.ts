import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import type { AppSettings, Device, Snippet, SshKey } from '../types';
import { secrets } from './secrets';

export const newId = () => Crypto.randomUUID();

export const DEVICE_COLORS = ['#C51A4A', '#2F81F7', '#3FB950', '#D29922', '#A371F7', '#F778BA', '#39C5CF', '#F0883E'];

export const DEFAULT_SNIPPETS: Snippet[] = [
  { id: 'builtin-temp', name: 'CPU temperature', command: 'vcgencmd measure_temp', sudo: false, deviceId: null },
  { id: 'builtin-throttle', name: 'Throttling status', command: 'vcgencmd get_throttled', sudo: false, deviceId: null },
  { id: 'builtin-disk', name: 'Disk usage', command: 'df -h', sudo: false, deviceId: null },
  { id: 'builtin-mem', name: 'Memory usage', command: 'free -h', sudo: false, deviceId: null },
  { id: 'builtin-usb', name: 'USB devices', command: 'lsusb', sudo: false, deviceId: null },
  { id: 'builtin-blk', name: 'Block devices', command: 'lsblk -o NAME,SIZE,TYPE,FSTYPE,MOUNTPOINT', sudo: false, deviceId: null },
  { id: 'builtin-ports', name: 'Listening ports', command: 'ss -tulpn', sudo: true, deviceId: null },
  { id: 'builtin-eeprom', name: 'Bootloader (EEPROM) status', command: 'rpi-eeprom-update', sudo: true, deviceId: null },
  { id: 'builtin-failed', name: 'Failed services', command: 'systemctl --failed --no-pager', sudo: false, deviceId: null },
  { id: 'builtin-who', name: 'Logged-in users', command: 'who -a', sudo: false, deviceId: null },
];

export const DEFAULT_SETTINGS: AppSettings = {
  appLock: false,
  terminalFontSize: 13,
  pollIntervalMs: 2500,
  temperatureUnit: 'C',
  themeMode: 'system',
  telemetry: { analytics: false, crashReports: false, asked: false },
};

export const DEMO_DEVICE: Device = {
  id: 'demo',
  name: 'Demo Pi 5',
  host: 'demo.local',
  port: 22,
  username: 'pi',
  authMethod: 'password',
  sudoWithPassword: false,
  color: '#C51A4A',
  createdAt: 0,
  demo: true,
};

interface AppState {
  devices: Device[];
  keys: SshKey[];
  snippets: Snippet[];
  settings: AppSettings;
  hydrated: boolean;

  addDevice(d: Omit<Device, 'id' | 'createdAt'>, password?: string): Promise<Device>;
  updateDevice(id: string, patch: Partial<Device>, password?: string): Promise<void>;
  removeDevice(id: string): Promise<void>;
  markSeen(id: string, model?: string): void;
  addDemoDevice(): void;
  /** Several simulated boards (screenshots, trying the fleet view). */
  addDemoFleet(): void;
  moveDevice(id: string, dir: -1 | 1): void;

  addKey(k: Omit<SshKey, 'id' | 'createdAt'>, privateKey: string, passphrase?: string): Promise<SshKey>;
  removeKey(id: string): Promise<void>;

  saveSnippet(s: Omit<Snippet, 'id'> & { id?: string }): void;
  removeSnippet(id: string): void;

  updateSettings(patch: Partial<AppSettings>): void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      devices: [],
      keys: [],
      snippets: DEFAULT_SNIPPETS,
      settings: DEFAULT_SETTINGS,
      hydrated: false,

      async addDevice(d, password) {
        const device: Device = { ...d, id: newId(), createdAt: Date.now() };
        if (password) await secrets.setDevicePassword(device.id, password);
        set({ devices: [...get().devices, device] });
        return device;
      },
      async updateDevice(id, patch, password) {
        if (password !== undefined) {
          if (password) await secrets.setDevicePassword(id, password);
          else await secrets.deleteDevicePassword(id);
        }
        set({ devices: get().devices.map((d) => (d.id === id ? { ...d, ...patch } : d)) });
      },
      async removeDevice(id) {
        await secrets.deleteDevicePassword(id).catch(() => {});
        set({
          devices: get().devices.filter((d) => d.id !== id),
          snippets: get().snippets.filter((s) => s.deviceId !== id),
        });
      },
      markSeen(id, model) {
        set({
          devices: get().devices.map((d) =>
            d.id === id ? { ...d, lastSeenAt: Date.now(), lastModel: model ?? d.lastModel } : d
          ),
        });
      },
      addDemoDevice() {
        if (get().devices.some((d) => d.id === DEMO_DEVICE.id)) return;
        set({ devices: [...get().devices, { ...DEMO_DEVICE, createdAt: Date.now() }] });
      },
      addDemoFleet() {
        const fleet: Device[] = [
          { ...DEMO_DEVICE, id: 'demo-ha', name: 'Home Lab', host: 'homelab.local', color: '#22B35E', lastModel: 'Raspberry Pi 5 Model B Rev 1.0' },
          { ...DEMO_DEVICE, id: 'demo-dns', name: 'Pi-hole', host: 'pihole.local', color: '#2F81F7', lastModel: 'Raspberry Pi 4 Model B Rev 1.5' },
          { ...DEMO_DEVICE, id: 'demo-cam', name: 'Bird Cam', host: 'birdcam.local', color: '#D29922', lastModel: 'Raspberry Pi Zero 2 W Rev 1.0' },
          { ...DEMO_DEVICE, id: 'demo-desk', name: 'Desk 400', host: 'desk-400.local', color: '#A371F7', lastModel: 'Raspberry Pi 400 Rev 1.1' },
        ].map((d) => ({ ...d, createdAt: Date.now(), lastSeenAt: Date.now() }));
        const existing = new Set(get().devices.map((d) => d.id));
        set({ devices: [...get().devices, ...fleet.filter((d) => !existing.has(d.id))] });
      },
      moveDevice(id, dir) {
        const list = [...get().devices];
        const i = list.findIndex((d) => d.id === id);
        const j = i + dir;
        if (i < 0 || j < 0 || j >= list.length) return;
        [list[i], list[j]] = [list[j], list[i]];
        set({ devices: list });
      },

      async addKey(k, privateKey, passphrase) {
        const key: SshKey = { ...k, id: newId(), createdAt: Date.now() };
        await secrets.setPrivateKey(key.id, privateKey);
        if (passphrase) await secrets.setPassphrase(key.id, passphrase);
        set({ keys: [...get().keys, key] });
        return key;
      },
      async removeKey(id) {
        await secrets.deleteKey(id).catch(() => {});
        set({ keys: get().keys.filter((k) => k.id !== id) });
      },

      saveSnippet(s) {
        const list = get().snippets;
        if (s.id && list.some((x) => x.id === s.id)) {
          set({ snippets: list.map((x) => (x.id === s.id ? ({ ...x, ...s } as Snippet) : x)) });
        } else {
          set({ snippets: [...list, { ...s, id: s.id ?? newId() } as Snippet] });
        }
      },
      removeSnippet(id) {
        set({ snippets: get().snippets.filter((s) => s.id !== id) });
      },

      updateSettings(patch) {
        set({ settings: { ...get().settings, ...patch } });
      },
    }),
    {
      name: 'pi-manager-state',
      version: 1,
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (s) => ({ devices: s.devices, keys: s.keys, snippets: s.snippets, settings: s.settings }),
      onRehydrateStorage: () => () => {
        useAppStore.setState({ hydrated: true });
      },
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<AppState>;
        return { ...current, ...p, settings: { ...DEFAULT_SETTINGS, ...(p.settings ?? {}) } };
      },
    }
  )
);

export function useDevice(id: string | undefined): Device | undefined {
  return useAppStore((s) => s.devices.find((d) => d.id === id));
}
