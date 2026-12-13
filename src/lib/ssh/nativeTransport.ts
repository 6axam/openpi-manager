import type SSHClientType from '@speedshield/react-native-ssh-sftp';

import type { Credentials, ShellSession, Transport } from './transport';

type SSHClientCtor = typeof SSHClientType;

let cachedModule: SSHClientCtor | null = null;

/**
 * The SSH library calls requireNativeModule() at import time, which throws in
 * Expo Go and on web. Load it lazily so the rest of the app (and demo mode)
 * keeps working there.
 */
function loadSsh(): SSHClientCtor {
  if (cachedModule) return cachedModule;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('@speedshield/react-native-ssh-sftp');
    cachedModule = (mod.default ?? mod) as SSHClientCtor;
    return cachedModule;
  } catch {
    throw new Error(
      'Native SSH module not available. Pi Manager needs a development build (npx expo run:android / run:ios) — it cannot run real SSH inside Expo Go or on web. Use the Demo device to explore the UI.'
    );
  }
}

export function isNativeSshAvailable(): boolean {
  try {
    loadSsh();
    return true;
  } catch {
    return false;
  }
}

export function generateKeyPair(type: 'ed25519' | 'rsa' | 'ecdsa', comment: string, bits?: number) {
  const SSH = loadSsh();
  const size = type === 'rsa' ? (bits ?? 4096) : type === 'ecdsa' ? 256 : 256;
  return SSH.generateKeyPair(type, undefined, size, comment);
}

export function getKeyDetails(privateKey: string) {
  return loadSsh().getKeyDetails(privateKey);
}

function describeError(e: unknown): Error {
  const msg = e instanceof Error ? e.message : String(e);
  if (/auth/i.test(msg)) return new Error(`Authentication failed — check username, password or key. (${msg})`);
  if (/timed? ?out|timeout/i.test(msg)) return new Error(`Connection timed out — is the Pi online and reachable? (${msg})`);
  if (/refused/i.test(msg)) return new Error(`Connection refused — is SSH enabled on the Pi? (${msg})`);
  if (/unknownhost|resolve|nodename/i.test(msg)) return new Error(`Host not found — check the hostname/IP. (${msg})`);
  return e instanceof Error ? e : new Error(msg);
}

async function openClient(creds: Credentials): Promise<SSHClientType> {
  const SSH = loadSsh();
  const opts = { loginTimeoutMs: 15000 };
  try {
    if (creds.privateKey) {
      return await SSH.connectWithKey(
        creds.host,
        creds.port,
        creds.username,
        creds.privateKey,
        creds.passphrase || undefined,
        undefined,
        opts
      );
    }
    return await SSH.connectWithPassword(creds.host, creds.port, creds.username, creds.password ?? '', undefined, opts);
  } catch (e) {
    throw describeError(e);
  }
}

const toFsPath = (p: string) => decodeURIComponent(p.replace(/^file:\/\//, ''));

export class NativeTransport implements Transport {
  readonly kind = 'ssh' as const;
  private client: SSHClientType | null = null;
  private connecting: Promise<void> | null = null;
  private sftpReady = false;

  constructor(private creds: Credentials) {}

  async connect(): Promise<void> {
    if (this.client) return;
    if (!this.connecting) {
      this.connecting = openClient(this.creds)
        .then((c) => {
          this.client = c;
        })
        .finally(() => {
          this.connecting = null;
        });
    }
    return this.connecting;
  }

  private async ensure(): Promise<SSHClientType> {
    await this.connect();
    if (!this.client) throw new Error('Not connected');
    return this.client;
  }

  async exec(command: string): Promise<string> {
    const client = await this.ensure();
    return client.execute(command);
  }

  async openShell(): Promise<ShellSession> {
    // A dedicated connection per shell: the native layer supports one shell per client
    // and this keeps the shell independent from background exec traffic.
    const client = await openClient(this.creds);
    const listeners = new Set<(chunk: string) => void>();
    client.on('Shell', (value: unknown) => {
      if (typeof value === 'string') listeners.forEach((l) => l(value));
    });
    // xterm PTY → colors, cursor keys and full-screen apps (htop, nano) work.
    await client.startShell('xterm' as never);
    let closed = false;
    return {
      write: (data) => client.writeToShell(data).then(() => undefined),
      onData(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      close() {
        if (closed) return;
        closed = true;
        listeners.clear();
        try {
          client.closeShell();
        } catch {}
        try {
          client.disconnect();
        } catch {}
      },
    };
  }

  private async sftp(): Promise<SSHClientType> {
    const client = await this.ensure();
    if (!this.sftpReady) {
      await client.connectSFTP();
      this.sftpReady = true;
    }
    return client;
  }

  async download(remotePath: string, localDir: string, onProgress?: (pct: number) => void): Promise<string> {
    const client = await this.sftp();
    if (onProgress) client.on('DownloadProgress', (v: unknown) => onProgress(Number(v)));
    return client.sftpDownload(remotePath, toFsPath(localDir));
  }

  async upload(localPath: string, remoteDir: string, onProgress?: (pct: number) => void): Promise<void> {
    const client = await this.sftp();
    if (onProgress) client.on('UploadProgress', (v: unknown) => onProgress(Number(v)));
    await client.sftpUpload(toFsPath(localPath), remoteDir);
  }

  close(): void {
    try {
      this.client?.disconnect();
    } catch {}
    this.client = null;
    this.sftpReady = false;
  }
}
