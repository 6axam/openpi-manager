/**
 * A Transport is the lowest layer: it knows how to run a command on a Pi and
 * open interactive shells. The real implementation uses native SSH; the demo
 * implementation simulates a Raspberry Pi so the UI works without hardware.
 */
export interface ExecOptions {
  /** Semantic name of the command, used by the demo transport to fake output. */
  tag?: string;
  /** The unwrapped command (before sudo/exit-code wrapping). Used by the demo transport. */
  raw?: string;
}

export interface ShellSession {
  write(data: string): Promise<void>;
  /** Subscribe to raw output. Returns an unsubscribe function. */
  onData(listener: (chunk: string) => void): () => void;
  close(): void;
}

export interface Transport {
  readonly kind: 'ssh' | 'demo';
  connect(): Promise<void>;
  /** Run a command and return combined raw output. */
  exec(command: string, options?: ExecOptions): Promise<string>;
  /** Opens a PTY shell on a dedicated SSH connection. */
  openShell(options?: ExecOptions): Promise<ShellSession>;
  /** Download a remote file into a local directory (filesystem path, no file://). Returns local path. */
  download(remotePath: string, localDir: string, onProgress?: (pct: number) => void): Promise<string>;
  /** Upload a local file (filesystem path) into a remote directory, keeping its name. */
  upload(localPath: string, remoteDir: string, onProgress?: (pct: number) => void): Promise<void>;
  close(): void;
}

export interface Credentials {
  host: string;
  port: number;
  username: string;
  password?: string;
  privateKey?: string;
  passphrase?: string;
  /** Pinned "SHA256:…" host key fingerprint to enforce (where supported). */
  hostKeyFingerprint?: string;
}
