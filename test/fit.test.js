import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { encode, decode } from '../src/encode.js';
import { fit, estimateTokens } from '../src/fit.js';

const lines = Array.from({ length: 5000 }, (_, i) => `2026-12-29 10:00:${i} INFO order ${i * 7919 % 100003} by user ${i * 31 % 977} done`);
lines[1200] = 'TypeError: cannot read id of undefined';
lines[1201] = '    at checkout (/app/cart.js:41:7)';
for (let i = 2000; i < 4900; i += 2) lines[i] = `2026-12-29 10:00:${i} ERROR retry ${i} failed`;
const log = lines.join('\n') + '\n';

test('a log that fits is packed whole', () => {
  assert.equal(fit(log, 1e6), encode(log));
  assert.equal(fit('short 1\n', 100), 'short 1\n');
});

test('a long log keeps the end and each different error, within the budget', () => {
  for (const budget of [700, 1500, 6000, 20000]) {
    const packed = fit(log, budget), text = decode(packed);
    assert.ok(estimateTokens(packed) <= budget);
    assert.ok(estimateTokens(packed) > budget * 0.7, `budget ${budget} is mostly used`);
    for (const line of [lines[1200], lines[1201], lines[4999]]) assert.ok(text.includes(line), `${budget}: ${line}`);
  }
});

test('kept lines and gaps together cover the log exactly', () => {
  const [note, ...rest] = decode(fit(log, 3000)).split('\n'), all = log.split('\n');
  let next = 0, kept = 0, missed = 0;
  for (const line of rest) {
    const gap = line.match(/^\[pinti: lines (\d+) to (\d+) left out\]$/);
    if (!gap) { assert.equal(line, all[next++]); kept++; continue; }
    assert.equal(Number(gap[1]), next + 1);
    for (; next < Number(gap[2]); next++) if (/ERROR|TypeError/.test(all[next])) missed++;
  }
  assert.equal(next, all.length);
  assert.ok(note.includes(`only ${kept} of ${all.length} lines are here. ${missed} lines that look like errors are left out.`));
});

test('one huge line does not use up the budget', () => {
  const huge = 'ERROR ' + 'x1 '.repeat(50000);
  const text = decode(fit(`first\nreal error: disk full\n${huge}\nlast line`, 300));
  assert.ok(text.includes('real error: disk full') && text.includes('last line') && !text.includes('x1 x1'));
  assert.throws(() => fit(huge, 300), /300 tokens is too small/);
  for (const bad of [0, -1, NaN, undefined]) assert.throws(() => fit(log, bad), RangeError);
});

test('works from the command line', () => {
  const pinti = (...args) => spawnSync(process.execPath, [fileURLToPath(new URL('../src/cli.js', import.meta.url)), ...args], { input: log });
  assert.equal(pinti('--max-tokens', '3000').stdout.toString(), fit(log, 3000));
  for (const args of [['--max-tokens', 'many'], ['--max-tokens', '0'], ['--max-tokens', '3000', '-d'], ['--max-tokens', '5']]) {
    const { status, stdout, stderr } = pinti(...args);
    assert.equal(status, 1);
    assert.equal(stdout.length, 0);
    assert.match(stderr.toString(), /^pinti: /);
  }
});

test('keeps a failed Go test, also in color', () => {
  for (const failed of ['--- FAIL: TestCheckout (0.02s)', '\x1b[31mFAIL\x1b[0m cart.TestCheckout', '\x1b[1;31mfatal\x1b[0m: no space left']) {
    const go = lines.map(line => line.replace('ERROR', 'INFO').replace('failed', 'done'));
    go[700] = failed;
    assert.ok(decode(fit(go.join('\n'), 1000)).includes(failed), failed);
  }
});
