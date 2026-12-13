/// <reference types="node" />
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { test } from 'node:test';

import { CommandError, Connection } from '../ssh/connection';
import type { ExecOptions, ShellSession, Transport } from '../ssh/transport';

const PASSWORD = "s3cr'et pw";

/**
 * exec() runs locally with sh (like a real Pi would). openShell() simulates a
 * PTY with sudo: it prints the password prompt, checks what gets typed and then
 * runs the staged script with sh.
 */
class FakePiTransport implements Transport {
  readonly kind = 'ssh' as const;
  execCommands: string[] = [];
  typed: string[] = [];
  promptsShown = 0;
  constructor(private readonly acceptPassword = PASSWORD) {}
  async connect() {}
  async exec(command: string, _o?: ExecOptions) {
    this.execCommands.push(command);
    return execFileSync('sh', ['-c', command]).toString();
  }
  async openShell(): Promise<ShellSession> {
    const listeners = new Set<(c: string) => void>();
    const emit = (s: string): void => {
      setTimeout(() => listeners.forEach((l) => l(s)), 5);
    };
    let pending: { path: string; id: string; tries: number } | null = null;
    const finish = (id: string, out: string, code: number) => emit(`${out}\n__PIM_E_${id}=${code}\n`);
    return {
      write: async (data) => {
        this.typed.push(data);
        if (data.includes('exec /bin/sh')) return;
        if (data.includes('"SH${?}"')) return emit('__PIM_SH0\n');
        if (data.includes('READY')) return emit('__PIM_READY\n');
        const m = data.match(/printf '__PIM_B_%s\\n' (\S+); sudo -k -S -p '__PIM_P''W__' sh '?([^';]+)'?;/);
        if (m) {
          pending = { id: m[1], path: m[2], tries: 0 };
          this.promptsShown++;
          return emit(`__PIM_B_${m[1]}\nWe trust you have received the usual lecture.\n__PIM_PW__`);
        }
        if (pending && data === '\x03') {
          const p = pending;
          pending = null;
          return finish(p.id, 'sudo: 1 incorrect password attempt', 1);
        }
        if (pending) {
          const p = pending;
          if (data !== `${this.acceptPassword}\n`) {
            p.tries++;
            this.promptsShown++;
            return emit('Sorry, try again.\n__PIM_PW__');
          }
          pending = null;
          let out = '';
          let code = 0;
          try {
            out = execFileSync('sh', [p.path]).toString();
          } catch (e) {
            const err = e as { stdout?: Buffer; status?: number };
            out = err.stdout?.toString() ?? '';
            code = err.status ?? 1;
          }
          return finish(p.id, out.replace(/\n$/, ''), code);
        }
      },
      onData: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      close: () => listeners.clear(),
    };
  }
  async download(): Promise<string> {
    throw new Error('n/a');
  }
  async upload() {}
  close() {}
}

test('sudo password never appears in any command line', async () => {
  const t = new FakePiTransport();
  const c = new Connection(t, async () => PASSWORD);
  const r = await c.run("echo hello; echo err >&2; id -un >/dev/null; printf 'quote: %s' \"it's\"", { sudo: true });
  assert.equal(r.code, 0);
  assert.equal(r.output, "hello\nerr\nquote: it's"); // lecture + prompt stripped, stderr merged
  for (const cmd of [...t.execCommands, ...t.typed.filter((x) => x !== `${PASSWORD}\n`)]) {
    assert.ok(!cmd.includes('s3cr'), `password leaked into: ${cmd}`);
  }
  // password typed exactly once, only after the prompt
  assert.equal(t.typed.filter((x) => x === `${PASSWORD}\n`).length, 1);
  // staged script deleted itself
  const staged = t.typed.join('').match(/\/tmp\/pim-sudo\.[A-Za-z0-9]+/)![0];
  assert.equal(existsSync(staged), false);
  assert.equal(existsSync(`${staged}.b64`), false);
});

test('sudo exit codes, long commands and serial execution', async () => {
  const t = new FakePiTransport();
  const c = new Connection(t, async () => PASSWORD);
  const r = await c.run('echo bad; exit 4', { sudo: true, check: false });
  assert.deepEqual(r, { output: 'bad', code: 4 });
  const big = 'x'.repeat(150_000); // > one staging chunk, > PTY line limits
  const long = await c.run(`printf %s ${big} | wc -c`, { sudo: true });
  assert.equal(long.output.trim(), '150000');
  const [a, b] = await Promise.all([c.run('echo one', { sudo: true }), c.run('echo two', { sudo: true })]);
  assert.equal(a.output, 'one');
  assert.equal(b.output, 'two');
});

test('a wrong stored sudo password is reported clearly', async () => {
  const t = new FakePiTransport('the-real-one');
  const c = new Connection(t, async () => PASSWORD);
  await assert.rejects(c.run('echo hi', { sudo: true }), (e: unknown) => e instanceof CommandError && /rejected/.test(e.message));
});

test('passwordless sudo uses plain sudo -n exec', async () => {
  const t = new FakePiTransport();
  const c = new Connection(t, async () => null);
  await c.run('true', { sudo: true, check: false });
  const script = Buffer.from(t.execCommands[0].match(/PIM_SCRIPT=(\S+)/)![1], 'base64').toString();
  assert.match(script, /^sudo -n sh -c /);
  assert.equal(t.typed.length, 0);
});
