/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { describeSchedule, nextRuns, parseCrontab, parseSystemCron, parseTimers, serializeCrontab, validateSchedule } from '../pi/cron';

const SAMPLE = `# m h  dom mon dow   command
MAILTO=""
# pim: Backup
30 2 * * * tar -czf /backup.tgz /home/pi
#pim-off# @reboot /home/pi/kiosk.sh
# a normal comment
*/5 * * * * echo hi
`;

test('parse/serialize crontab round-trips and preserves unknown lines', () => {
  const lines = parseCrontab(SAMPLE);
  const jobs = lines.filter((l) => l.kind === 'job');
  assert.equal(jobs.length, 3);
  assert.deepEqual(jobs[0], { kind: 'job', schedule: '30 2 * * *', command: 'tar -czf /backup.tgz /home/pi', enabled: true, label: 'Backup' });
  assert.equal(jobs[1].kind === 'job' && jobs[1].enabled, false);
  assert.equal(jobs[1].kind === 'job' && jobs[1].schedule, '@reboot');
  assert.ok(lines.some((l) => l.kind === 'env' && l.name === 'MAILTO'));
  assert.equal(serializeCrontab(lines), SAMPLE);
});

test('describeSchedule', () => {
  assert.equal(describeSchedule('* * * * *'), 'Every minute');
  assert.equal(describeSchedule('*/5 * * * *'), 'Every 5 minutes');
  assert.equal(describeSchedule('0 * * * *'), 'Every hour');
  assert.equal(describeSchedule('30 2 * * *'), 'At 02:30 every day');
  assert.equal(describeSchedule('0 8 * * 1-5'), 'At 08:00 on weekdays');
  assert.equal(describeSchedule('0 4 * * sun'), 'At 04:00 on Sunday');
  assert.equal(describeSchedule('0 0 1 * *'), 'At 00:00 on day 1 of the month');
  assert.equal(describeSchedule('@daily'), 'At 00:00 every day');
  assert.equal(describeSchedule('@reboot'), 'At every boot');
  assert.match(describeSchedule('61 * * * *'), /^Invalid/);
});

test('validateSchedule', () => {
  assert.equal(validateSchedule('*/15 9-17 * * mon-fri'), null);
  assert.ok(validateSchedule('* * *'));
  assert.ok(validateSchedule('0 24 * * *'));
  assert.ok(validateSchedule('*/0 * * * *'));
});

test('nextRuns', () => {
  const from = new Date(2024, 0, 1, 10, 7, 30); // Mon 1 Jan 2024 10:07
  assert.deepEqual(nextRuns('*/15 * * * *', 2, from).map((d) => [d.getHours(), d.getMinutes()]), [[10, 15], [10, 30]]);
  const daily = nextRuns('30 2 * * *', 1, from)[0];
  assert.deepEqual([daily.getDate(), daily.getHours(), daily.getMinutes()], [2, 2, 30]);
  const sunday = nextRuns('0 4 * * 7', 1, from)[0];
  assert.equal(sunday.getDay(), 0);
  assert.equal(sunday.getDate(), 7);
  // dom OR dow when both restricted: the 15th or any Friday
  const either = nextRuns('0 0 15 * 5', 1, from)[0];
  assert.equal(either.getDate(), 5); // Fri 5 Jan
  assert.deepEqual(nextRuns('@reboot', 3, from), []);
});

test('system cron and timers parsing', () => {
  const sys = parseSystemCron('@@/etc/crontab\nSHELL=/bin/sh\n17 * * * * root cd / && run-parts /etc/cron.hourly\n@@/etc/cron.d/x\n@reboot pi /home/pi/x.sh');
  assert.deepEqual(sys, [
    { source: '/etc/crontab', schedule: '17 * * * *', user: 'root', command: 'cd / && run-parts /etc/cron.hourly' },
    { source: '/etc/cron.d/x', schedule: '@reboot', user: 'pi', command: '/home/pi/x.sh' },
  ]);
  const timers = parseTimers('Id=b.timer\nUnit=b.service\nNextElapseUSecRealtime=\n\nId=a.timer\nUnit=a.service\nDescription=A\nActiveState=active');
  assert.deepEqual(timers.map((x) => x.id), ['a.timer', 'b.timer']);
});
