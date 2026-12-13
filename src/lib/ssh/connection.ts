import { q, stripAnsi, toBase64 } from '../shell';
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

/**
 * The SSH server runs exec commands through the user's *login shell*, which
 * may be bash, zsh, fish, csh… Instead of relying on its syntax, ship the
 * script base64-encoded and run it with POSIX sh. This one-liner parses the
 * same way in every common shell (no $?, backslashes or nested quotes).
 */
export function posixWrap(script: string): string {
  return `env PIM_SCRIPT=${toBase64(script)} sh -c 'eval "$(printf %s "$PIM_SCRIPT" | base64 -d)"'`;
}

const SH_READY = /__PIM_SH0/;

/**
 * Interactive PTY sessions start in the user's login shell. Switch to /bin/sh
 * before typing our scripts. The readiness probe uses ${?}, which only a POSIX
 * shell expands (fish rejects it), so seeing "SH0" proves the switch happened.
 */
export async function enterPosixShell(shell: ShellSession, timeoutMs = 15000): Promise<void> {
  let buf = '';
  let ready = false;
  const unsub = shell.onData((c) => {
    buf += c;
    if (SH_READY.test(buf)) ready = true;
  });
  try {
    await shell.write(' exec /bin/sh\n');
    const started = Date.now();
    while (!ready) {
      if (Date.now() - started > timeoutMs) throw new Error('Could not start /bin/sh on the device');
      await shell.write(` printf '__PIM_%s\\n' "SH\${?}"\n`);
      await new Promise((r) => setTimeout(r, 400));
    }
    // Let duplicate probe output drain before the caller starts parsing.
    await new Promise((r) => setTimeout(r, 200));
  } finally {
    unsub();
  }
}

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

/** Prompt marker; built from two quoted halves so the typed text never contains it. */
const PW_MARK = '__PIM_PW__';
const PW_PROMPT_ARG = `'__PIM_P''W__'`;
const INCORRECT_PW = 'The sudo password stored for this device was rejected. Update it in the device settings.';

/**
 * Runs commands as root when sudo needs a password, without ever putting the
 * password on a command line (where `ps` or shell history could see it):
 *
 * 1. the command is staged in a private temp file via a normal exec,
 * 2. a dedicated PTY shell runs `sudo -k -S -p <marker> sh <file>`,
 * 3. only when sudo prints the marker do we type the password into the PTY.
 */
class PrivilegedShell {
  private buffer = '';
  private listener: ((chunk: string) => void) | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private seq = 0;
  closed = false;

  private constructor(private readonly shell: ShellSession) {
    shell.onData((chunk) => {
      this.buffer += chunk;
      this.listener?.(chunk);
    });
  }

  static async open(transport: Transport): Promise<PrivilegedShell> {
    const shell = await transport.openShell();
    await enterPosixShell(shell);
    const p = new PrivilegedShell(shell);
    // Leading space + no HISTFILE keeps our commands out of shell history; no echo,
    // no CRLF translation, no pagers or colors so output parses like an exec.
    await shell.write(
      ` unset HISTFILE; stty -echo -onlcr 2>/dev/null; export PAGER=cat SYSTEMD_PAGER= SYSTEMD_COLORS=0 TERM=dumb DEBIAN_FRONTEND=noninteractive; printf '__PIM_%s\\n' READY\n`
    );
    await p.waitFor(/__PIM_READY\r?\n/, 15000);
    p.buffer = '';
    return p;
  }

  private waitFor(re: RegExp, timeoutMs: number): Promise<RegExpMatchArray> {
    return new Promise((resolve, reject) => {
      const check = () => {
        const m = this.buffer.match(re);
        if (m) {
          clearTimeout(timer);
          this.listener = null;
          resolve(m);
        }
      };
      const timer = setTimeout(() => {
        this.listener = null;
        reject(new Error('Timed out waiting for the privileged shell'));
      }, timeoutMs);
      this.listener = check;
      check();
    });
  }

  /** Run a staged script as root. Serialized: one command at a time. */
  exec(scriptPath: string, password: string, timeoutMs: number): Promise<RunResult> {
    const job = this.queue.then(() => this.execNow(scriptPath, password, timeoutMs));
    this.queue = job.catch(() => undefined);
    return job;
  }

  private execNow(scriptPath: string, password: string, timeoutMs: number): Promise<RunResult> {
    const id = `${Date.now().toString(36)}${++this.seq}`;
    this.buffer = '';
    return new Promise<RunResult>((resolve, reject) => {
      let prompts = 0;
      const endRe = new RegExp(`__PIM_E_${id}=(\\d+)`);
      const timer = setTimeout(() => {
        this.listener = null;
        this.close();
        reject(new Error(`Timed out after ${Math.round(timeoutMs / 1000)}s (sudo)`));
      }, timeoutMs);
      const onData = () => {
        // Answer each password prompt exactly once; a second prompt means a wrong password.
        const count = this.buffer.split(PW_MARK).length - 1;
        while (prompts < count) {
          prompts++;
          if (prompts === 1) this.shell.write(`${password}\n`).catch(() => {});
          else this.shell.write('\x03').catch(() => {});
        }
        const m = this.buffer.match(endRe);
        if (!m || m.index === undefined) return;
        clearTimeout(timer);
        this.listener = null;
        let out = this.buffer.slice(0, m.index).replace(/\r\n/g, '\n');
        const begin = out.indexOf(`__PIM_B_${id}\n`);
        if (begin >= 0) out = out.slice(begin + `__PIM_B_${id}\n`.length);
        // Drop sudo's lecture/prompt: real output starts after the (last) prompt.
        const lastPrompt = out.lastIndexOf(PW_MARK);
        if (lastPrompt >= 0) out = out.slice(lastPrompt + PW_MARK.length).replace(/^\n/, '');
        const code = parseInt(m[1], 10) || 0;
        if (prompts > 1) reject(new CommandError(INCORRECT_PW, code || 1, out));
        else resolve({ output: out.replace(/\n$/, ''), code });
      };
      this.listener = onData;
      this.shell
        .write(` printf '__PIM_B_%s\\n' ${id}; sudo -k -S -p ${PW_PROMPT_ARG} sh ${q(scriptPath)}; printf '\\n__PIM_E_%s=%s\\n' ${id} "$?"\n`)
        .catch((e) => {
          clearTimeout(timer);
          this.listener = null;
          this.close();
          reject(e);
        });
    });
  }

  close() {
    this.closed = true;
    this.listener = null;
    this.shell.close();
  }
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
  private privileged: Promise<PrivilegedShell> | null = null;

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

  async run(command: string, opts: RunOptions = {}): Promise<RunResult> {
    const { sudo = false, timeoutMs = 30000, tag, check = true } = opts;
    const password = sudo && !this.isDemo ? await this.sudoPassword() : null;
    const { output, code } = password
      ? await this.runWithSudoPassword(command, password, timeoutMs, tag)
      : await this.execWrapped(sudo ? `sudo -n sh -c ${q(command)}` : `sh -c ${q(command)}`, command, timeoutMs, tag);

    if (check && code !== 0) {
      if (sudo && /a password is required|no tty present|incorrect password/i.test(output)) {
        throw new CommandError(SUDO_HINT, code, output);
      }
      const firstLine = output.trim().split('\n').slice(-3).join('\n') || `exit code ${code}`;
      throw new CommandError(firstLine, code, output);
    }
    return { output, code };
  }

  private async execWrapped(base: string, raw: string, timeoutMs: number, tag?: string): Promise<RunResult> {
    const wrapped = posixWrap(`${base} 2>&1; printf '\\n${RC_MARK}%s\\n' "$?"`);
    const out = await this.limiter.run(() => withTimeout(this.transport.exec(wrapped, { tag, raw }), timeoutMs, tag ?? raw.slice(0, 60)));
    const text = out.replace(/\r\n/g, '\n');
    const idx = text.lastIndexOf(RC_MARK);
    let output = text;
    let code = 0;
    if (idx >= 0) {
      code = parseInt(text.slice(idx + RC_MARK.length), 10) || 0;
      output = text.slice(0, idx);
    }
    return { output: output.replace(/\n$/, ''), code };
  }

  /** Stage the command in a private temp file (it deletes itself when run). */
  private async stageScript(command: string, tag?: string): Promise<string> {
    const body = `exec </dev/null 2>&1\nrm -f -- "$0"\n${command}\n`;
    const b64 = toBase64(body);
    const CHUNK = 60000;
    const first = await this.execWrapped(
      `sh -c ${q(`umask 077; t=$(mktemp /tmp/pim-sudo.XXXXXX) && printf %s ${q(b64.slice(0, CHUNK))} > "$t.b64" && echo "$t"`)}`,
      'stage',
      30000,
      tag
    );
    const path = first.output.trim().split('\n').pop() ?? '';
    if (first.code !== 0 || !path.startsWith('/tmp/pim-sudo.')) throw new Error(`Could not stage command: ${first.output}`);
    for (let i = CHUNK; i < b64.length; i += CHUNK) {
      await this.execWrapped(`sh -c ${q(`printf %s ${q(b64.slice(i, i + CHUNK))} >> ${q(`${path}.b64`)}`)}`, 'stage', 30000, tag);
    }
    const dec = await this.execWrapped(`sh -c ${q(`base64 -d < ${q(`${path}.b64`)} > ${q(path)} && rm -f ${q(`${path}.b64`)}`)}`, 'stage', 30000, tag);
    if (dec.code !== 0) throw new Error(`Could not stage command: ${dec.output}`);
    return path;
  }

  private async runWithSudoPassword(command: string, password: string, timeoutMs: number, tag?: string): Promise<RunResult> {
    const path = await this.stageScript(command, tag);
    if (!this.privileged) {
      this.privileged = PrivilegedShell.open(this.transport).catch((e) => {
        this.privileged = null;
        throw e;
      });
    }
    let shell = await this.privileged;
    if (shell.closed) {
      this.privileged = null;
      return this.runWithSudoPassword(command, password, timeoutMs, tag);
    }
    try {
      return await shell.exec(path, password, timeoutMs);
    } catch (e) {
      if (shell.closed) this.privileged = null;
      throw e;
    }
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
    if (!this.isDemo) await enterPosixShell(shell);
    const password = opts.sudo && !this.isDemo ? await this.sudoPassword() : null;
    // With a password, sudo prompts on the PTY and we type it in (never on a command line).
    const body = !opts.sudo
      ? command
      : password
        ? `sudo -k -S -p ${PW_PROMPT_ARG} sh -c ${q(command)}`
        : `sudo -n sh -c ${q(command)}`;
    let passwordSent = false;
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
      const pw = buffer.indexOf(PW_MARK);
      if (pw >= 0) {
        buffer = buffer.slice(0, pw) + buffer.slice(pw + PW_MARK.length);
        if (password && !passwordSent) {
          passwordSent = true;
          shell.write(`${password}\n`).catch(() => {});
        } else {
          onOutput(`\n${INCORRECT_PW}\n`);
          shell.write('\x03').catch(() => {});
        }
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
    // Leading space and no HISTFILE keep the command out of shell history.
    const script =
      ` unset HISTFILE; stty -echo 2>/dev/null; export DEBIAN_FRONTEND=noninteractive; printf '__PIM_%s\\n' START; ` +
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
    this.privileged?.then((p) => p.close()).catch(() => {});
    this.privileged = null;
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
