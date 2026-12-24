import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
const pinti = (args, input = '') => spawnSync(process.execPath, [cli, ...args], { input, maxBuffer: 2 ** 28 });
const log = Array.from({ length: 300 }, (_, i) => `2026-12-23 10:00:${i} INFO çok order ${i} done\r\n`).join('');

test('compacts and restores any bytes through pipes', () => {
  for (const input of [Buffer.from(log), Buffer.from('\uFEFF' + log), Buffer.concat([Buffer.from(log), Buffer.from([0xff, 0xfe, 0xa0, 0x85, 10])]), Buffer.from('a 1\n'), Buffer.alloc(0)]) {
    const packed = pinti([], input);
    assert.equal(packed.status, 0);
    if (input.length > 1000) assert.ok(packed.stdout.length < input.length * 0.6);
    assert.deepEqual(pinti(['-d'], packed.stdout).stdout, input);
  }
});

test('reads files in order', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pinti-'));
  try {
    const [a, b] = ['a.log', 'b.log'].map(n => join(dir, n));
    writeFileSync(a, log); writeFileSync(b, 'last line 1\n');
    assert.equal(pinti(['-d'], pinti([a, b]).stdout).stdout.toString(), log + 'last line 1\n');
  } finally { rmSync(dir, { recursive: true }); }
});

test('fails clearly', () => {
  for (const [args, input] of [[['/no/such/file']], [['--nope']], [['-d'], '#pintilogger/1 old\n']]) {
    const r = pinti(args, input);
    assert.equal(r.status, 1);
    assert.equal(r.stdout.length, 0);
    assert.match(r.stderr.toString(), /^pinti: /);
  }
});


test('UTF-8 survives a shared high surrogate in changing emoji', () => {
  const raw = Buffer.from(Array.from({ length: 100 }, (_, i) =>
    'INFO payment processed for customer ' + (i % 2 ? '😀' : '😃') + i).join('\n'));
  const packed = pinti([], raw);
  assert.equal(packed.status, 0);
  assert.ok(packed.stdout.toString().startsWith('#pintilogger/3'));
  assert.deepEqual(pinti(['-d'], packed.stdout).stdout, raw);
});
