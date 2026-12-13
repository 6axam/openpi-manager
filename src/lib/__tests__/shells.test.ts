/// <reference types="node" />
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';

import { posixWrap } from '../ssh/connection';

/** Login shells people actually use on Pis. Tests run with whichever are installed. */
const SHELLS = ['fish', 'bash', 'zsh', 'dash', 'sh'].filter((s) => {
  try {
    execFileSync('sh', ['-c', `command -v ${s}`]);
    return true;
  } catch {
    return false;
  }
});

// A script using everything fish would choke on if passed raw: $?, backslashes,
// single quotes, $(...), pipes, &&, redirections and a non-zero exit.
const SCRIPT = `printf 'a\\tb\\n'; echo "it's $((1+2))"; x=$(echo sub); echo "$x" | tr a-z A-Z; false || echo fallback; (exit 3); printf '\\n__PIM_RC=%s\\n' "$?"`;

test(`posixWrap runs identically in: ${SHELLS.join(', ')}`, () => {
  assert.ok(SHELLS.includes('sh'));
  const outputs = SHELLS.map((sh) => execFileSync(sh, ['-c', posixWrap(SCRIPT)]).toString());
  for (const [i, out] of outputs.entries()) {
    assert.equal(out, outputs[0], `${SHELLS[i]} differs`);
  }
  assert.equal(outputs[0], "a\tb\nit's 3\nSUB\nfallback\n\n__PIM_RC=3\n");
});

test('posixWrap handles large scripts (file write chunks)', () => {
  const big = `printf %s ${'x'.repeat(60000)} | wc -c`;
  assert.equal(execFileSync('sh', ['-c', posixWrap(big)]).toString().trim(), '60000');
});
