/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { groupStacks, parseContainerTop, parseHealth, parseSize, parseStats } from '../pi/docker';
import { parseListing } from '../pi/files';
import { parsePinctrl, parseRaspiGpio } from '../pi/gpio';
import { splitNmcli } from '../pi/network';
import { parseUpgradable } from '../pi/packages';
import { buildTree, computeProcs, ownerFromCgroup, parsePidStat, parseProcDetail, parseProcSample } from '../pi/processes';
import { parseServices } from '../pi/services';
import { cpuPercent, decodeThrottled, parseMetrics } from '../pi/system';
import { cleanTerminalOutput } from '../ssh/connection';

test('parseMetrics reads every section', () => {
  const out = [
    '@@stat', 'cpu  100 0 50 800 50 0 0 0 0 0', 'cpu0 25 0 12 200 12 0 0 0 0 0',
    '@@load', '0.42 0.30 0.20 1/200 1234',
    '@@mem', 'MemTotal:        8000000 kB', 'MemAvailable:    6000000 kB', 'SwapTotal: 100 kB', 'SwapFree: 50 kB',
    '@@temp', '51234',
    '@@freq', '2400000',
    '@@throttled', 'throttled=0x50005',
    '@@volt', 'volt=0.8800V',
    '@@uptime', '3600.50 100.00',
    '@@disk', '/dev/root 1000 250 750 25% /',
    '@@net', 'lo: 5 0 0 0 0 0 0 0 5 0 0 0 0 0 0 0', 'eth0: 1000 0 0 0 0 0 0 0 200 0 0 0 0 0 0 0', 'docker0: 99 0 0 0 0 0 0 0 99 0 0 0 0 0 0 0',
    '@@ip', '192.168.1.2 fd00::1',
    '@@procs', '180',
  ].join('\n');
  const m = parseMetrics(out);
  assert.equal(m.cores.length, 1);
  assert.deepEqual(m.load, [0.42, 0.3, 0.2]);
  assert.equal(m.memTotalKb, 8000000);
  assert.equal(m.tempC, 51.234);
  assert.equal(m.cpuFreqMhz, 2400);
  assert.equal(m.throttled, 0x50005);
  assert.equal(m.voltage, 0.88);
  assert.equal(m.uptimeSec, 3600.5);
  assert.equal(m.diskUsedKb, 250);
  assert.equal(m.netRxBytes, 1000);
  assert.equal(m.netTxBytes, 200);
  assert.deepEqual(m.ips, ['192.168.1.2', 'fd00::1']);
  assert.equal(m.processes, 180);
});

test('parseMetrics tolerates missing vcgencmd / thermal zone', () => {
  const m = parseMetrics('@@stat\ncpu 1 0 0 1 0 0 0 0\n@@temp\n@@throttled\n@@volt\n');
  assert.equal(m.tempC, null);
  assert.equal(m.throttled, null);
  assert.equal(m.voltage, null);
});

test('cpuPercent and decodeThrottled', () => {
  assert.equal(cpuPercent(undefined, { total: 10, idle: 5 }), 0);
  assert.equal(cpuPercent({ total: 100, idle: 80 }, { total: 200, idle: 130 }), 50);
  assert.deepEqual(decodeThrottled(0x50005), { now: ['Under-voltage', 'Throttled'], past: ['Under-voltage', 'Throttled'] });
  assert.deepEqual(decodeThrottled(0), { now: [], past: [] });
});

test('parseServices merges units and unit files', () => {
  const units = [
    'ssh.service loaded active running OpenBSD Secure Shell server',
    '● bad.service loaded failed failed Broken thing',
    'cron.service loaded active running Regular background program processing daemon',
  ].join('\n');
  const files = ['ssh.service enabled enabled', 'cron.service enabled enabled', 'nginx.service disabled enabled', 'getty@.service enabled enabled'].join('\n');
  const s = parseServices(units, files);
  assert.deepEqual(s.map((x) => x.name), ['bad', 'cron', 'nginx', 'ssh']);
  assert.equal(s.find((x) => x.name === 'bad')!.active, 'failed');
  assert.equal(s.find((x) => x.name === 'nginx')!.enabled, 'disabled');
});

test('parsePidStat handles comm with spaces and parens', () => {
  const st = parsePidStat('1234 (Web (Content) x) S 1 1234 1234 0 -1 4194560 100 0 0 0 150 50 0 0 20 5 7 0 9999 0');
  assert.ok(st);
  assert.equal(st!.comm, 'Web (Content) x');
  assert.equal(st!.state, 'S');
  assert.equal(st!.ppid, 1);
  assert.equal(st!.ticks, 200);
  assert.equal(st!.nice, 5);
  assert.equal(st!.threads, 7);
});

test('computeProcs derives live CPU from tick deltas (top-style)', () => {
  const mk = (jiffies: number, ticksA: number, ticksB: number) =>
    parseProcSample(
      [
        '@@stat', `cpu  ${jiffies} 0 0 0 0 0 0 0`,
        '@@ncpu', '4',
        '@@mem', '1000',
        '@@ps', '  10     1 pi                     100 01:00 99.0 python3 app.py', '  11    10 root                   250 02:00 0.5 worker --x',
        '@@pstat', `10 (python3) R 1 10 10 0 -1 0 0 0 0 0 ${ticksA} 0 0 0 20 0 2 0 1 0`, `11 (worker) S 10 11 11 0 -1 0 0 0 0 0 ${ticksB} 0 0 0 20 0 1 0 1 0`,
      ].join('\n')
    );
  const a = mk(1000, 100, 50);
  const first = computeProcs(undefined, a);
  assert.equal(first[0].cpu, 99); // falls back to ps lifetime average
  const b = mk(1400, 200, 50); // 400 jiffies across 4 cores; pid 10 used 100 ticks = one full core
  const procs = computeProcs(a, b);
  assert.equal(procs[0].cpu, 100);
  assert.equal(procs[1].cpu, 0);
  assert.equal(procs[0].mem, 10);
  assert.equal(procs[1].command, 'worker');
  const tree = buildTree(procs, 'cpu');
  assert.deepEqual(tree.map((r) => [r.pid, r.depth]), [[10, 0], [11, 1]]);
});

test('ownerFromCgroup maps cgroups to services and containers', () => {
  assert.deepEqual(ownerFromCgroup('0::/system.slice/nginx.service'), { kind: 'service', unit: 'nginx.service' });
  assert.deepEqual(ownerFromCgroup('0::/system.slice/docker-0123456789abcdef0123.scope'), { kind: 'container', id: '0123456789abcdef0123' });
  assert.equal(ownerFromCgroup('0::/user.slice/user-1000.slice/session-3.scope')!.kind, 'session');
  assert.equal(ownerFromCgroup('0::/user.slice/user-1000.slice/user@1000.service/app.slice/x.scope')!.kind, 'other');
});

test('parseProcDetail', () => {
  const d = parseProcDetail(
    42,
    ['@@stat', '42 (node) S 1 42 42 0 -1 0 0 0 0 0 30 10 0 0 20 0 11 0 5 0', '@@cmd', 'node server.js ', '@@status', 'VmRSS:\t72000 kB', 'VmSize:\t300000 kB',
      '@@cgroup', '0::/system.slice/app.service', '@@exe', '/usr/bin/node', '@@cwd', '/srv', '@@fds', '0', '@@user', 'pi', '@@start', 'Tue Dec 10 08:12:44 2024',
      '@@children', '  43 worker', '@@ports', 'tcp 0.0.0.0:3000', '@@sys', 'cpu  1000 0 0 0 0 0 0 0', '4', '8000000'].join('\n')
  );
  assert.equal(d.comm, 'node');
  assert.equal(d.ticks, 40);
  assert.equal(d.openFiles, null); // fd dir unreadable
  assert.deepEqual(d.children, [{ pid: 43, comm: 'worker' }]);
  assert.deepEqual(d.owner, { kind: 'service', unit: 'app.service' });
  assert.equal(d.rssKb, 72000);
});

test('parseListing handles dirs, symlinks and names with spaces', () => {
  const out = ['d\td\t4096\t1700000000.5\t755\tpi\tDocuments\t->\t', 'f\tf\t12\t1700000000\t644\tpi\tmy notes.txt\t->\t', 'l\td\t7\t1700000000\t777\troot\tdata\t->\t/mnt/usb', 'f\tf\t1\t1700000000\t644\tpi\tlast.txt\t->'].join('\n');
  const e = parseListing('/home/pi', out);
  assert.equal(e.length, 4);
  assert.equal(e[3].name, 'last.txt');
  assert.equal(e[0].isDirLike, true);
  assert.equal(e[1].path, '/home/pi/my notes.txt');
  assert.equal(e[2].type, 'link');
  assert.equal(e[2].isDirLike, true);
  assert.equal(e[2].linkTarget, '/mnt/usb');
});

test('GPIO parsers: pinctrl and raspi-gpio', () => {
  const pc = parsePinctrl(' 17: op dh pd | hi // GPIO17 = output\n 4: ip    pu | hi // GPIO4 = input\n  2: a3    pu | hi // GPIO2 = SDA1');
  assert.deepEqual(pc[17], { bcm: 17, mode: 'output', func: 'output', level: 1, pull: 'down' });
  assert.equal(pc[4].mode, 'input');
  assert.equal(pc[4].pull, 'up');
  assert.equal(pc[2].mode, 'alt');
  // Raspberry Pi 5 / Debian 13 output (unconfigured pins report "no" and "--")
  const pi5 = parsePinctrl('0: ip    pu | hi // ID_SDA/GPIO0 = input\n 2: no    pu | -- // GPIO2 = none\n 17: op dl pd | lo // GPIO17 = output');
  assert.equal(Object.keys(pi5).length, 3);
  assert.equal(pi5[0].mode, 'input');
  assert.equal(pi5[2].mode, 'none');
  assert.equal(pi5[17].mode, 'output');
  const rg = parseRaspiGpio('GPIO 17: level=0 fsel=1 func=OUTPUT pull=DOWN\nGPIO 2: level=1 fsel=4 alt=0 func=SDA1 pull=UP');
  assert.equal(rg[17].mode, 'output');
  assert.equal(rg[17].level, 0);
  assert.equal(rg[2].func, 'sda1');
});

test('parseUpgradable and splitNmcli', () => {
  const u = parseUpgradable('Listing...\nopenssl/stable-security 3.0.15-1~deb12u1 arm64 [upgradable from: 3.0.14-1~deb12u2]');
  assert.deepEqual(u, [{ name: 'openssl', origin: 'stable-security', newVersion: '3.0.15-1~deb12u1', currentVersion: '3.0.14-1~deb12u2' }]);
  assert.deepEqual(splitNmcli('*:My\\:Net:80:WPA2'), ['*', 'My:Net', '80', 'WPA2']);
});

test('cleanTerminalOutput handles CR progress bars and ANSI', () => {
  assert.equal(cleanTerminalOutput('10%\r50%\r100%\r\ndone\r\n'), '100%\ndone\n');
  assert.equal(cleanTerminalOutput('\x1b[32mok\x1b[0m'), 'ok');
});

test('docker: sizes, stats, health, top and stacks', () => {
  assert.equal(parseSize('1.5KiB'), 1536);
  assert.equal(parseSize('2MB'), 2_000_000);
  assert.equal(parseSize('0B'), 0);
  const st = parseStats({ Name: 'web', CPUPerc: '12.50%', MemUsage: '100MiB / 1GiB', MemPerc: '9.77%', NetIO: '1kB / 2kB', BlockIO: '3MB / 4MB', PIDs: '7' });
  assert.equal(st.cpuPct, 12.5);
  assert.equal(st.memBytes, 100 * 1024 * 1024);
  assert.equal(st.memLimitBytes, 1024 ** 3);
  assert.equal(st.netTx, 2000);
  assert.equal(st.blockWrite, 4_000_000);
  assert.equal(st.pids, 7);
  assert.equal(parseHealth('Up 2 hours (unhealthy)'), 'unhealthy');
  assert.equal(parseHealth('Up 5 seconds (health: starting)'), 'starting');
  assert.equal(parseHealth('Up 2 days'), undefined);
  assert.deepEqual(parseContainerTop('PID USER %CPU RSS ELAPSED COMMAND\n1200 root 6.5 805000 2-22:01:00 python3 -m homeassistant'), [
    { pid: 1200, user: 'root', cpu: 6.5, rssKb: 805000, elapsed: '2-22:01:00', args: 'python3 -m homeassistant' },
  ]);
  const base = { image: '', state: 'running', status: '', ports: '', createdAt: '' };
  const stacks = groupStacks([
    { ...base, id: '1', name: 'solo' },
    { ...base, id: '2', name: 'b1', composeProject: 'b' },
    { ...base, id: '3', name: 'a1', composeProject: 'a', composeDir: '/srv/a' },
  ]);
  assert.deepEqual(stacks.map((s) => s.name), ['a', 'b', '']);
  assert.equal(stacks[0].dir, '/srv/a');
});
