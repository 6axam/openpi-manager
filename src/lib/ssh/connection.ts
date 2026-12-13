import { q, stripAnsi } from '../shell';
import type { ShellSession, Transport } from './transport';

export interface RunOptions {
  sudo?: boolean;
  /** JS-side timeout. The native exec can't be cancelled, so long jobs should use stream(). */
  timeoutMs?: number;
  tag?: string;
  /** Throw CommandError on non-zero exit (default true). */
  check?: boolean;
}

export interface RunResult {
  output: string;
  code: number;
}

export class CommandError extends Error {
  constructor(
    message: string,
    public readonly code: number,
    public readonly output: string
  ) {
    super(message);
  }
}

const RC_MARK = '__PIM_RC=';
const SUDO_HINT =
  'sudo needs a password. Enable "Use password for sudo" in the device settings, or configure passwordless sudo on the Pi.';

/** Simple promise semaphore so we don't open dozens of channels at once. */
class Limiter {
  private active = 0;
  private queue: (() => void)[] = [];
  constructor(private readonly max: number) {}
  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.max) await new Promise<void>((r) => this.queue.push(r));
    this.active++;
    try {
      return await fn();
    } finally {
      this.active--;
      this.queue.shift()?.();
    }
  }
}

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`Timed out after ${Math.round(ms / 1000)}s: ${what}`)), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      }
    );
  });
}

export interface StreamHandle {
  /** Resolves with the exit code once the command finishes. */
  done: Promise<number>;
  /** Send input (e.g. "y\n") to the running command. */
  write(data: string): Promise<void>;
  cancel(): void;
}

export class Connection {
  private limiter = new Limiter(3);

  constructor(
    public readonly transport: Transport,
    private readonly sudoPassword: () => Promise<string | null>
  ) {}

  get isDemo() {
    return this.transport.kind === 'demo';
  }

  connect() {
    return this.transport.connect();
  }

  /** Wrap a command with sudo, piping the stored password if configured. */
  async sudoWrap(command: string): Promise<string> {
    const pw = await this.sudoPassword();
    const inner = `sh -c ${q(command)}`;
    if (pw) return `printf '%s\\n' ${q(pw)} | sudo -S -p '' ${inner}`;
    return `sudo -n ${inner}`;
  }

  async run(command: string, opts: RunOptions = {}): Promise<RunResult> {
    const { sudo = false, timeoutMs = 30000, tag, check = true } = opts;
    const base = sudo ? await this.sudoWrap(command) : `sh -c ${q(command)}`;
    const wrapped = `${base} 2>&1; printf '\\n${RC_MARK}%s\\n' "$?"`;

    const raw = await this.limiter.run(() =>
      withTimeout(this.transport.exec(wrapped, { tag, raw: command }), timeoutMs, tag ?? command.slice(0, 60))
    );
    const text = raw.replace(/\r\n/g, '\n');
    const idx = text.lastIndexOf(RC_MARK);
    let output = text;
    let code = 0;
    if (idx >= 0) {
      code = parseInt(text.slice(idx + RC_MARK.length), 10) || 0;
      output = text.slice(0, idx);
    }
    output = output.replace(/\n$/, '');

    if (check && code !== 0) {
      if (sudo && /a password is required|no tty present|incorrect password/i.test(output)) {
        throw new CommandError(SUDO_HINT, code, output);
      }
      const firstLine = output.trim().split('\n').slice(-3).join('\n') || `exit code ${code}`;
      throw new CommandError(firstLine, code, output);
    }
    return { output, code };
  }

  /** Convenience: run and return trimmed output. */
  async text(command: string, opts: RunOptions = {}): Promise<string> {
    return (await this.run(command, opts)).output.trim();
  }

  /**
   * Run a long command (apt upgrade, docker pull…) on a dedicated PTY and stream
   * its output live. Output before/after the markers (MOTD, prompt) is hidden.
   */
  async stream(
    command: string,
    onOutput: (chunk: string) => void,
    opts: { sudo?: boolean; tag?: string } = {}
  ): Promise<StreamHandle> {
    const shell: ShellSession = await this.transport.openShell({ tag: opts.tag, raw: command });
    const body = opts.sudo ? await this.sudoWrap(command) : command;
    let buffer = '';
    let started = false;
    let resolveDone!: (code: number) => void;
    const done = new Promise<number>((r) => (resolveDone = r));
    let finished = false;

    const finish = (code: number) => {
      if (finished) return;
      finished = true;
      unsub();
      resolveDone(code);
      setTimeout(() => shell.close(), 300);
    };

    const unsub = shell.onData((chunk) => {
      if (finished) return;
      buffer += chunk;
      if (!started) {
        const m = buffer.match(/__PIM_START\r?\n/);
        if (!m || m.index === undefined) return;
        started = true;
        buffer = buffer.slice(m.index + m[0].length);
      }
      const doneMatch = buffer.match(/__PIM_DONE=(\d+)/);
      if (doneMatch && doneMatch.index !== undefined) {
        const out = buffer.slice(0, doneMatch.index);
        if (out) onOutput(out);
        finish(parseInt(doneMatch[1], 10));
        return;
      }
      // Hold back a little in case a marker is split across chunks.
      const safe = buffer.length - 16;
      if (safe > 0) {
        onOutput(buffer.slice(0, safe));
        buffer = buffer.slice(safe);
      }
    });

    // printf with %s keeps the markers out of the echoed command line.
    const script =
      `stty -echo 2>/dev/null; export DEBIAN_FRONTEND=noninteractive; printf '__PIM_%s\\n' START; ` +
      `${body}; printf '\\n__PIM_%s=%s\\n' DONE "$?"; exit\n`;
    await shell.write(script);

    return {
      done,
      write: (d) => shell.write(d),
      cancel: () => {
        shell.write('\x03').catch(() => {});
        finish(130);
      },
    };
  }

  close() {
    this.transport.close();
  }
}

/**
 * Turn raw PTY output into display lines: strips ANSI codes and handles
 * carriage-return progress bars by keeping only the last segment of a line.
 */
export function cleanTerminalOutput(raw: string): string {
  return raw
    .replace(/\r+\n/g, '\n')
    .split('\n')
    .map((line) => {
      const parts = line.split('\r').filter((p) => p.length > 0);
      return stripAnsi(parts.length ? parts[parts.length - 1] : '');
    })
    .join('\n');
}
