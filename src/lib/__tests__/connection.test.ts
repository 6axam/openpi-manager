/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { getMetrics, getSystemInfo } from '../pi/system';
import { listServices, serviceAction } from '../pi/services';
import { readTextFile, writeTextFile, listDir } from '../pi/files';
import { CommandError, Connection } from '../ssh/connection';
import { DemoTransport } from '../ssh/demoTransport';
import type { ShellSession, Transport } from '../ssh/transport';

const demo = () => new Connection(new DemoTransport(), async () => null);

test('Connection works end-to-end against the demo Pi', async () => {
  const c = demo();
  await c.connect();
  const info = await getSystemInfo(c);
  assert.match(info.model, /Raspberry Pi 5/);
  const m = await getMetrics(c);
  assert.ok(m.memTotalKb > 0);
  await serviceAction(c, 'nginx.service', 'start');
  assert.equal((await listServices(c)).find((s) => s.name === 'nginx')!.active, 'active');
  await writeTextFile(c, '/home/pi/new.txt', 'héllo\n');
  assert.equal(await readTextFile(c, '/home/pi/new.txt'), 'héllo\n');
  assert.ok((await listDir(c, '/home/pi')).some((e) => e.name === 'new.txt'));
});

/** A transport that really runs commands with the local sh, to test wrapping. */
class LocalTransport implements Transport {
  readonly kind = 'ssh' as const;
  async connect() {}
  async exec(command: string) {
    const { execFileSync } = await import('node:child_process');
    return execFileSync('sh', ['-c', command]).toString().replace(/\n/g, '\r\n'); // mimic Android CRLF
  }
  async openShell(): Promise<ShellSession> {
    throw new Error('n/a');
  }
  async download(): Promise<string> {
    throw new Error('n/a');
  }
  async upload() {}
  close() {}
}

test('run() captures output and exit codes through real sh', async () => {
  const c = new Connection(new LocalTransport(), async () => null);
  assert.deepEqual(await c.run("echo 'it''s'; echo err >&2"), { output: "its\nerr\n", code: 0 });
  const r = await c.run('echo nope; exit 3', { check: false });
  assert.equal(r.code, 3);
  assert.equal(r.output, 'nope\n');
  await assert.rejects(c.run('exit 7'), (e: unknown) => e instanceof CommandError && e.code === 7);
});
