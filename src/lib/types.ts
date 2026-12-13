export type AuthMethod = 'password' | 'key';

export interface Device {
  id: string;
  name: string;
  host: string;
  port: number;
  username: string;
  authMethod: AuthMethod;
  /** Id of an SSH key in the key store, when authMethod === 'key'. */
  keyId?: string;
  /** Pipe the stored password to `sudo -S` when passwordless sudo is unavailable. */
  sudoWithPassword: boolean;
  color: string;
  createdAt: number;
  lastSeenAt?: number;
  lastModel?: string;
  /** Trusted SSH host key (pinned on first connect, verified on every connect). */
  hostKey?: { type: string; fingerprint: string; trustedAt: number };
  /** Demo devices use a simulated transport so the app can be explored without hardware. */
  demo?: boolean;
}

export interface SshKey {
  id: string;
  name: string;
  type: string;
  publicKey: string;
  createdAt: number;
  hasPassphrase: boolean;
}

export interface Snippet {
  id: string;
  name: string;
  command: string;
  /** Run with sudo. */
  sudo: boolean;
  /** null = available on every device. */
  deviceId: string | null;
}

export interface AppSettings {
  appLock: boolean;
  terminalFontSize: number;
  pollIntervalMs: number;
  temperatureUnit: 'C' | 'F';
  themeMode: 'system' | 'light' | 'dark';
  /** Official builds only: opt-in anonymous telemetry. */
  telemetry: { analytics: boolean; crashReports: boolean; asked: boolean };
}
