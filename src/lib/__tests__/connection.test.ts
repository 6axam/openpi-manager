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

test('docker and process monitoring work against the demo Pi', async () => {
  const { containerStatsOne, containerTop, inspectContainer, listContainers, bulkAction } = await import('../pi/docker');
  const { sampleProcesses, computeProcs, getProcDetail } = await import('../pi/processes');
  const c = demo();
  const containers = await listContainers(c);
  const ha = containers.find((x) => x.name === 'homeassistant')!;
  assert.equal(ha.composeProject, 'home');
  assert.equal(ha.health, 'healthy');
  const st = await containerStatsOne(c, ha.id);
  assert.ok(st && st.memBytes > 0);
  assert.ok((await containerTop(c, ha.id)).length >= 1);
  assert.equal(((await inspectContainer(c, ha.id)) as { Name: string }).Name, '/homeassistant');
  await bulkAction(c, containers.filter((x) => x.composeProject === 'monitoring').map((x) => x.id), 'stop');
  assert.ok((await listContainers(c)).filter((x) => x.composeProject === 'monitoring').every((x) => x.state === 'exited'));

  const a = await sampleProcesses(c);
  const b = await sampleProcesses(c);
  const procs = computeProcs(a, b);
  assert.ok(procs.length > 5 && procs.some((p) => p.cpu > 0));
  const d = await getProcDetail(c, 1200);
  assert.equal(d.owner?.kind, 'container');
});

test('alerts install/status/disable and cron edits against the demo Pi', async () => {
  const { DEFAULT_ALERT_CONFIG, disableAlerts, getAlertStatus, installAlerts } = await import('../pi/alerts');
  const { parseCrontab, readCrontab } = await import('../pi/cron');
  const c = demo();
  assert.equal((await getAlertStatus(c)).installed, false);
  const cfg = { ...DEFAULT_ALERT_CONFIG, channels: { ntfy: { server: 'https://ntfy.sh', topic: 'pi-test' } } };
  await installAlerts(c, cfg, 'Demo Pi');
  const st = await getAlertStatus(c);
  assert.equal(st.installed, true);
  assert.equal(st.config?.channels.ntfy?.topic, 'pi-test');
  // existing jobs are preserved and the alert job is added exactly once
  await installAlerts(c, cfg, 'Demo Pi');
  const jobs = parseCrontab(await readCrontab(c, 'user')).filter((l) => l.kind === 'job');
  assert.equal(jobs.filter((j) => j.kind === 'job' && j.command.includes('alerts.sh')).length, 1);
  assert.ok(jobs.length >= 4);
  await disableAlerts(c);
  assert.equal((await getAlertStatus(c)).installed, false);
});
