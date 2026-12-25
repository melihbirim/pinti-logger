import test from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { recorder } from '../src/winston.js';
import { decode } from '../src/encode.js';

// Works the way a Winston logger does: an object stream piped into each transport.
function logger(transport, level = 'debug') {
  const stream = Object.assign(new PassThrough({ objectMode: true }), { level, levels: { error: 0, warn: 1, info: 2, debug: 3 } });
  stream.pipe(transport);
  return (level, message) => stream.write({ level, message, [Symbol.for('level')]: level, [Symbol.for('message')]: JSON.stringify({ level, message }) });
}
const messages = text => decode(text).trim().split('\n').map(l => JSON.parse(l).message);
const setup = (options, level) => {
  const dumps = [], r = recorder({ onError: t => { dumps.push(messages(t)); }, ...options });
  return { dumps, r, log: logger(r, level) };
};

test('hands over the lines before an error', async () => {
  const { dumps, r, log } = setup();
  for (let i = 0; i < 40; i++) log('debug', `step ${i}`);
  log('error', 'boom');
  await r.end();
  await r.end();
  assert.deepEqual(dumps, [[...Array.from({ length: 40 }, (_, i) => `step ${i}`), 'boom']]);
});

test('stays silent without an error, and level picks what counts as one', async () => {
  for (const [options, expected] of [[{}, []], [{ level: 'warn' }, [['a', 'b']]]]) {
    const { dumps, r, log } = setup(options);
    log('debug', 'a'); log('warn', 'b');
    await r.end();
    assert.deepEqual(dumps, expected);
  }
});

test('leaves out lines below the level of the logger', async () => {
  const { dumps, r, log } = setup({}, 'info');
  log('debug', 'hidden'); log('info', 'shown'); log('error', 'boom');
  await r.end();
  assert.deepEqual(dumps, [['shown', 'boom']]);
});

test('logging while or after it ends does not throw', async () => {
  let release;
  const r = recorder({ onError: () => new Promise(resolve => { release = resolve; }) });
  const log = logger(r);
  log('error', 'boom');
  const end = r.end();
  await new Promise(resolve => setTimeout(resolve, 10));
  log('info', 'during');
  release();
  await end;
  log('info', 'late');
  await new Promise(setImmediate);
});

test('refuses a level the logger does not have', () => {
  assert.throws(() => logger(recorder({ level: 'nope', onError() {} })), RangeError);
});
