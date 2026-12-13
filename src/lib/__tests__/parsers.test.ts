/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseListing } from '../pi/files';
import { parsePinctrl, parseRaspiGpio } from '../pi/gpio';
import { splitNmcli } from '../pi/network';
import { parseUpgradable } from '../pi/packages';
import { parseProcesses } from '../pi/processes';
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

test('parseProcesses', () => {
  const out = 'PID USER %CPU %MEM RSS ELAPSED COMMAND COMMAND\n  812 pi  12.5  1.2 24000 01:02:03 python3 python3 /home/pi/app.py --flag\n    1 root  0.0  0.1 11520 3-01:12:44 systemd /sbin/init';
  const p = parseProcesses(out);
  assert.equal(p.length, 2);
  assert.deepEqual(p[0], { pid: 812, user: 'pi', cpu: 12.5, mem: 1.2, rssKb: 24000, elapsed: '01:02:03', command: 'python3', args: 'python3 /home/pi/app.py --flag' });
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
