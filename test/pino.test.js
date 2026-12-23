import test from 'node:test';
import assert from 'node:assert/strict';
import { recorder } from '../src/pino.js';
import { decode } from '../src/encode.js';

// Writes the way Pino does: it sets lastLevel, then passes one finished line.
const logTo = r => (level, msg) => { r.lastLevel = level; r.write(JSON.stringify({ level, msg }) + '\n'); };
const messages = text => decode(text).trim().split('\n').map(l => JSON.parse(l).msg);

test('hands over the last lines on an error, then starts again', () => {
  const dumps = [], log = logTo(recorder({ lines: 100, onError: t => { dumps.push(t); } }));
  for (let i = 0; i < 250; i++) log(20, `step ${i}`);
  assert.equal(dumps.length, 0);
  log(50, 'boom'); log(60, 'fatal');
  assert.ok(dumps[0].startsWith('#pintilogger/2'));
  assert.deepEqual(messages(dumps[0]), [...Array.from({ length: 99 }, (_, i) => `step ${i + 151}`), 'boom']);
  assert.deepEqual(messages(dumps[1]), ['fatal']);
});

test('a failing or logging onError never breaks or loops the app', async t => {
  const errors = t.mock.method(console, 'error', () => {});
  let calls = 0, log;
  log = logTo(recorder({ onError: () => { calls++; log(50, 'nested'); throw new Error('sync'); } }));
  log(50, 'a');
  assert.equal(calls, 1);

  const dumps = [];
  log = logTo(recorder({ onError: async text => { dumps.push(text); await null; log(50, 'nested'); throw new Error('async'); } }));
  log(50, 'b'); log(50, 'c');
  await new Promise(setImmediate);
  assert.equal(dumps.length, 1);
  assert.equal(errors.mock.callCount(), 2);
  log(50, 'd');
  assert.deepEqual(messages(dumps[1]), ['c', 'nested', 'd']);
  await new Promise(setImmediate);
});

test('needs an onError function', () => assert.throws(() => recorder({}), TypeError));
