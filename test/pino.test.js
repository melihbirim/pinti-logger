import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { recorder } from '../src/pino.js';
import { decode } from '../src/encode.js';

// Writes the way Pino does: it sets lastLevel, then passes one finished line.
const logTo = r => (level, msg) => { r.lastLevel = level; r.write(JSON.stringify({ level, msg }) + '\n'); };
const messages = text => decode(text).trim().split('\n').map(l => JSON.parse(l).msg);

test('hands over the lines around an error, then starts again', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const dumps = [], log = logTo(recorder({ lines: 100, onError: t => { dumps.push(t); } }));
  for (let i = 0; i < 250; i++) log(20, `step ${i}`);
  log(50, 'boom'); log(30, 'request 7 failed'); log(50, 'boom again');
  t.mock.timers.tick(99);
  assert.equal(dumps.length, 0);
  t.mock.timers.tick(1);
  assert.ok(dumps[0].startsWith('#pintilogger/3'));
  assert.deepEqual(messages(dumps[0]), [...Array.from({ length: 97 }, (_, i) => `step ${i + 153}`), 'boom', 'request 7 failed', 'boom again']);
  log(60, 'fatal');
  t.mock.timers.tick(100);
  assert.deepEqual(messages(dumps[1]), ['fatal']);
  assert.equal(dumps.length, 2);
});

test('a flood of lines after an error does not push out the lines before it', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const dumps = [], log = logTo(recorder({ lines: 10, onError: t => { dumps.push(t); } }));
  for (let i = 0; i < 20; i++) log(20, `before ${i}`);
  log(50, 'boom');
  for (let i = 0; i < 20; i++) log(20, `after ${i}`);
  assert.deepEqual(messages(dumps[0]), ['before 16', 'before 17', 'before 18', 'before 19', 'boom', 'after 0', 'after 1', 'after 2', 'after 3', 'after 4']);
});

test('hands over at exit when the app ends before the wait is over', () => {
  const code = `import { recorder } from ${JSON.stringify(new URL('../src/pino.js', import.meta.url).href)};
    const r = recorder({ onError: t => process.stdout.write(t) });
    r.lastLevel = 60; r.write('fatal\\n'); process.exit(3);`;
  const { status, stdout } = spawnSync(process.execPath, ['--input-type=module', '-e', code]);
  assert.equal(status, 3);
  assert.equal(stdout.toString(), 'fatal\n');
});

test('a failing or logging onError never breaks or loops the app', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const errors = t.mock.method(console, 'error', () => {});
  let calls = 0, log;
  log = logTo(recorder({ onError: () => { calls++; log(50, 'nested'); throw new Error('sync'); } }));
  log(50, 'a');
  t.mock.timers.tick(1000);
  assert.equal(calls, 1);

  const dumps = [];
  log = logTo(recorder({ onError: async text => { dumps.push(text); await null; log(50, 'nested'); throw new Error('async'); } }));
  log(50, 'b');
  t.mock.timers.tick(100);
  await new Promise(setImmediate);
  t.mock.timers.tick(1000);
  assert.equal(dumps.length, 1);
  assert.equal(errors.mock.calls.filter(c => String(c.arguments[0]).startsWith('pinti-logger:')).length, 2);
  log(50, 'd');
  t.mock.timers.tick(100);
  assert.deepEqual(messages(dumps[1]), ['nested', 'd']);
  await new Promise(setImmediate);
  assert.ok(!process.listeners('exit').some(f => f.name === 'handOver'));
});

test('needs an onError function', () => assert.throws(() => recorder({}), TypeError));


test('independent errors trigger during delivery and end awaits both callbacks', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const dumps = [];
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const r = recorder({ onError: async text => { dumps.push(messages(text)); await pending; } });
  const log = logTo(r);
  log(50, 'first');
  t.mock.timers.tick(100);
  log(50, 'second');
  t.mock.timers.tick(100);
  assert.deepEqual(dumps, [['first'], ['second']]);
  let done = false;
  const end = r.end().then(() => { done = true; });
  await new Promise(setImmediate);
  assert.equal(done, false);
  release();
  await end;
  assert.equal(done, true);
});

test('end flushes an outstanding error, even with no further writes', async () => {
  const dumps = [];
  const r = recorder({ onError: text => dumps.push(messages(text)) });
  logTo(r)(50, 'boom');
  await r.end();
  await r.end();
  assert.deepEqual(dumps, [['boom']]);
});
