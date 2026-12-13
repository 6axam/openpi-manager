/// <reference types="node" />
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, IncomingMessage } from 'node:http';
import { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { AlertConfig, DEFAULT_ALERT_CONFIG, generateScript, parseStatus, validateConfig } from '../pi/alerts';

const SHELL = existsSync('/bin/dash') ? '/bin/dash' : '/bin/sh'; // dash is /bin/sh on Raspberry Pi OS

interface Req {
  url: string;
  headers: IncomingMessage['headers'];
  body: string;
}

async function withServer(fn: (base: string, reqs: Req[]) => Promise<void>) {
  const reqs: Req[] = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      reqs.push({ url: req.url ?? '', headers: req.headers, body });
      res.end('ok');
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as AddressInfo).port;
  try {
    await fn(`http://127.0.0.1:${port}`, reqs);
  } finally {
    server.close();
  }
}

function run(script: string, home: string, env: Record<string, string>, args: string[] = []) {
  // async spawn so the in-process HTTP server can answer curl.
  return new Promise<{ code: number; out: string }>((resolve) => {
    const p = spawn(SHELL, [script, ...args], { env: { PATH: process.env.PATH ?? '', HOME: home, ...env } as unknown as NodeJS.ProcessEnv, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', (d: Buffer) => (out += d));
    p.stderr.on('data', (d: Buffer) => (out += d));
    p.on('close', (code) => resolve({ code: code ?? 1, out }));
  });
}

test('validateConfig rejects unsafe values', () => {
  assert.equal(validateConfig(DEFAULT_ALERT_CONFIG), null);
  const bad = (patch: Partial<AlertConfig>) => validateConfig({ ...DEFAULT_ALERT_CONFIG, ...patch });
  assert.ok(bad({ channels: { ntfy: { server: 'https://ntfy.sh', topic: 'a b' } } }));
  assert.ok(bad({ channels: { ntfy: { server: "https://x'; rm -rf /", topic: 'ok' } } }));
  assert.ok(bad({ channels: { telegram: { botToken: 'nope', chatId: '1' } } }));
  assert.ok(bad({ rules: [{ ...DEFAULT_ALERT_CONFIG.rules[0], id: '../x' }] }));
});

test('generated script passes sh -n', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pim-'));
  const f = join(dir, 'a.sh');
  writeFileSync(f, generateScript({ ...DEFAULT_ALERT_CONFIG, channels: { ntfy: { server: 'https://ntfy.sh', topic: 'x' }, telegram: { botToken: '1:abc', chatId: '-100' }, webhook: { url: 'https://example.com/h', format: 'slack' } } }, `It's "my" Pi`));
  execFileSync(SHELL, ['-n', f]);
});

test('alert lifecycle end-to-end: fire, wait for duration, remind, resolve', async () => {
  await withServer(async (base, reqs) => {
    const home = mkdtempSync(join(tmpdir(), 'pim-home-'));
    const cfg: AlertConfig = {
      ...DEFAULT_ALERT_CONFIG,
      repeatMinutes: 0,
      rules: [
        { id: 'temp', name: 'Hot', metric: 'temperature', op: '>', threshold: 70, forMinutes: 0, enabled: true },
        { id: 'mem', name: 'Mem', metric: 'memory', op: '>', threshold: 90, forMinutes: 5, enabled: true },
        { id: 'off', name: 'Off', metric: 'disk', op: '>', threshold: 1, forMinutes: 0, enabled: false },
      ],
      channels: { ntfy: { server: base, topic: 'topic1' }, webhook: { url: `${base}/hook`, format: 'discord' } },
    };
    const script = join(home, 'alerts.sh');
    writeFileSync(script, generateScript(cfg, 'Lab "Pi"'));
    const state = join(home, '.local/state/pi-manager/alerts');

    // 1) temperature breached → immediate alert on both channels; memory breached but must last 5 min
    let r = await run(script, home, { PIM_TEST_temperature: '81.5', PIM_TEST_memory: '95' });
    assert.equal(r.code, 0, r.out);
    assert.equal(reqs.length, 2);
    const ntfy = reqs.find((x) => x.url === '/topic1')!;
    assert.match(String(ntfy.headers.title), /Hot/);
    assert.match(String(ntfy.headers.title), /^[\x20-\x7e]+$/); // headers stay ASCII
    assert.match(ntfy.body, /81\.5°C \(threshold > 70°C\)/);
    const hook = JSON.parse(reqs.find((x) => x.url === '/hook')!.body);
    assert.match(hook.content, /\*\*.*Hot\*\*\n/);
    assert.ok(existsSync(join(state, 'temp.fired')));
    assert.ok(existsSync(join(state, 'mem.since')));
    assert.ok(!existsSync(join(state, 'mem.fired')));

    // 2) still breached → no duplicate notification (repeat disabled)
    r = await run(script, home, { PIM_TEST_temperature: '82', PIM_TEST_memory: '95' });
    assert.equal(reqs.length, 2);

    // 3) memory breach started >5 min ago → fires now
    writeFileSync(join(state, 'mem.since'), String(Math.floor(Date.now() / 1000) - 400));
    r = await run(script, home, { PIM_TEST_temperature: '82', PIM_TEST_memory: '96' });
    assert.equal(reqs.length, 4);
    assert.ok(existsSync(join(state, 'mem.fired')));

    // 4) back to normal → resolved notifications, state cleared
    r = await run(script, home, { PIM_TEST_temperature: '50', PIM_TEST_memory: '40' });
    assert.equal(reqs.length, 8);
    assert.ok(!existsSync(join(state, 'temp.fired')));
    assert.ok(reqs.slice(-2).some((x) => /resolved/.test(String(x.headers.title ?? x.body))));

    const history = readFileSync(join(state, 'history.log'), 'utf8').trim().split('\n');
    assert.deepEqual(history.map((l) => l.split('|')[1]), ['ALERT', 'ALERT', 'RESOLVED', 'RESOLVED']);

    // status parser understands the state the script produced
    const status = parseStatus(`@@cron\n1\n@@script\nyes\n@@curl\nyes\n@@last\n${readFileSync(join(state, 'last_run'), 'utf8')}\n@@fired\n@@values\ntemp=50\n@@history\n${history.join('\n')}\n@@config\n`);
    assert.equal(status.installed, true);
    assert.equal(status.history[0].state, 'RESOLVED');
    assert.equal(status.values.temp, '50');

    // 5) --test sends one notification per channel
    r = await run(script, home, {}, ['--test']);
    assert.equal(r.code, 0, r.out);
    assert.equal(reqs.length, 10);
  });
});

test('repeat reminders after the configured interval', async () => {
  await withServer(async (base, reqs) => {
    const home = mkdtempSync(join(tmpdir(), 'pim-home-'));
    const script = join(home, 'a.sh');
    writeFileSync(script, generateScript({ ...DEFAULT_ALERT_CONFIG, repeatMinutes: 30, rules: [{ id: 'cpu', name: 'CPU', metric: 'cpu', op: '>', threshold: 80, forMinutes: 0, enabled: true }], channels: { ntfy: { server: base, topic: 't' } } }, 'Pi'));
    await run(script, home, { PIM_TEST_cpu: '99' });
    assert.equal(reqs.length, 1);
    const state = join(home, '.local/state/pi-manager/alerts');
    writeFileSync(join(state, 'cpu.notified'), String(Math.floor(Date.now() / 1000) - 31 * 60));
    await run(script, home, { PIM_TEST_cpu: '99' });
    assert.equal(reqs.length, 2);
    assert.match(String(reqs[1].headers.title), /still/);
  });
});

test('secrets never appear in curl arguments', async () => {
  await withServer(async (base, reqs) => {
    const home = mkdtempSync(join(tmpdir(), 'pim-home-'));
    // A curl wrapper that records its argv before calling the real curl.
    const bin = join(home, 'bin');
    execFileSync('mkdir', ['-p', bin]);
    const realCurl = execFileSync('sh', ['-c', 'command -v curl']).toString().trim();
    writeFileSync(join(bin, 'curl'), `#!/bin/sh\nprintf '%s\\n' "$*" >> "${home}/argv.log"\nexec ${realCurl} "$@"\n`, { mode: 0o755 });
    const script = join(home, 'a.sh');
    const cfg: AlertConfig = {
      ...DEFAULT_ALERT_CONFIG,
      channels: {
        ntfy: { server: base, topic: 'secret-topic-123', token: 'tk_SECRET_ntfy' },
        webhook: { url: `${base}/hook/SECRET_WEBHOOK_PATH`, format: 'generic' },
        push: {
          targets: [
            { token: 'ExponentPushToken[SECRETpushTokenA]', deviceId: 'dev-a', label: 'Phone A', addedAt: 0 },
            { token: 'ExponentPushToken[SECRETpushTokenB]', deviceId: 'dev-b', label: 'Phone B', addedAt: 0 },
          ],
        },
      },
    };
    writeFileSync(script, generateScript(cfg, 'Pi'));
    const r = await run(script, home, { PATH: `${bin}:${process.env.PATH}`, PIM_PUSH_URL: `${base}/push` }, ['--test']);
    assert.equal(r.code, 0, r.out);
    assert.equal(reqs.length, 4);
    const pushes = reqs.filter((x) => x.url === '/push').map((x) => JSON.parse(x.body));
    assert.deepEqual(pushes.map((p) => [p.to, p.data.deviceId, p.channelId]), [
      ['ExponentPushToken[SECRETpushTokenA]', 'dev-a', 'alerts'],
      ['ExponentPushToken[SECRETpushTokenB]', 'dev-b', 'alerts'],
    ]);
    assert.match(pushes[0].title, /test alert/);
    assert.equal(reqs.find((x) => x.url === '/secret-topic-123')!.headers.authorization, 'Bearer tk_SECRET_ntfy');
    assert.ok(reqs.some((x) => x.url === '/hook/SECRET_WEBHOOK_PATH'));
    const argv = readFileSync(join(home, 'argv.log'), 'utf8');
    assert.equal(argv.split('\n').filter(Boolean).length, 4);
    assert.ok(!/SECRET|secret-topic/.test(argv), `secret leaked into argv:\n${argv}`);
  });
});
