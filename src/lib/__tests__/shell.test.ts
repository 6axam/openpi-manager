/// <reference types="node" />
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';

import { baseName, formatBytes, fromBase64, joinPath, parentPath, q, stripAnsi, toBase64 } from '../shell';

test('q() round-trips arbitrary strings through a real POSIX shell', () => {
  const nasty = ["simple", "with space", "it's", `"double"`, '$HOME `id` $(id)', 'tab\there', 'new\nline', '', 'ünïcødé 🍓', "'''", '\\back\\slash'];
  for (const s of nasty) {
    const out = execFileSync('sh', ['-c', `printf %s ${q(s)}`]).toString();
    assert.equal(out, s);
  }
});

test('base64 helpers round-trip UTF-8 and match coreutils', () => {
  const samples = ['', 'a', 'ab', 'abc', 'hello\nworld\n', 'ünïcødé 🍓 °C', 'x'.repeat(1000)];
  for (const s of samples) {
    assert.equal(fromBase64(toBase64(s)), s);
    assert.equal(toBase64(s), Buffer.from(s, 'utf8').toString('base64'));
  }
});

test('path helpers', () => {
  assert.equal(joinPath('/', 'etc'), '/etc');
  assert.equal(joinPath('/home/pi/', 'a b'), '/home/pi/a b');
  assert.equal(parentPath('/home/pi'), '/home');
  assert.equal(parentPath('/home'), '/');
  assert.equal(parentPath('/'), '/');
  assert.equal(baseName('/home/pi/file.txt'), 'file.txt');
});

test('stripAnsi and formatBytes', () => {
  assert.equal(stripAnsi('\x1b[1;32mgreen\x1b[0m text'), 'green text');
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(1536), '1.5 KB');
  assert.equal(formatBytes(5 * 1024 ** 3), '5.0 GB');
});
