import test from 'node:test';
import assert from 'node:assert/strict';
import { encode, decode, HEADER } from '../src/encode.js';

// Short text comes back unchanged, so also repeat it until the encoder really runs.
const roundtrip = s => {
  for (const text of [s, Array(60).fill(s).join('\n'), `${HEADER}\n${s}`]) assert.equal(decode(encode(text)), text);
};

test('awkward input survives a round trip', () => {
  for (const s of [
    '', '\n', '\n\n\n', 'one line', 'a 1\na 2\n', 'a 1\r\na 2\r\n',
    '~ home ~/x1\n~ home ~/x2', '=1 fake\n=1 fake', '!bang\n!bang', '#hash 1\n#hash 2',
    '1 2 3\n4 5 6', '  pad  1  \n  pad  2  ', 'cost $1 $& $$\ncost $2 $& $$',
    '{"id":"a1","n":[1,2]}\n{"id":"b2","n":[3,4]}', 'çok 1 😀\nçok 2 😀', '\uFEFFbom 1\n\u2028x 2\n\u00a0x 3',
  ]) roundtrip(s);
});

test('random input survives a round trip', () => {
  const parts = ['a', '7', '~', '=', '!', '#', ' ', '\n', '\r', '\t', '"', '$&', '\u0001', 'é', ':'];
  for (let n = 0; n < 1000; n++) {
    roundtrip(Array.from({ length: 40 }, () => parts[Math.floor(Math.random() * parts.length)]).join(''));
  }
});

test('repeated lines shrink', () => {
  const s = Array.from({ length: 500 }, (_, i) => `INFO order ${i} accepted for customer c${i} in ${i % 90} ms`).join('\n');
  assert.ok(encode(s).length < s.length * 0.5);
});

test('a long token without digits stays fast', () => {
  const start = performance.now();
  roundtrip('a'.repeat(1_000_000));
  assert.ok(performance.now() - start < 2000);
});

test('a date is written once per template, and again when it changes', () => {
  const line = (day, i) => `2026-12-${day} 10:00:${10 + i} INFO order ${i} accepted for a customer`;
  const s = [...Array(40).keys()].map(i => line(i < 20 ? 22 : 23, i)).join('\n');
  roundtrip(s);
  assert.equal(encode(s).split('2026-12-').length - 1, 2);
});

test('text that would not shrink comes back unchanged', () => {
  assert.equal(encode('GET /a 200\nGET /a 404'), 'GET /a 200\nGET /a 404');
  assert.ok(encode(HEADER).startsWith(HEADER + '\n'));
  assert.throws(() => decode('#pintilogger/1 old'));
});

test('fields separated by | are split', () => {
  const s = Array.from({ length: 200 }, (_, i) => `20171223-22:15:${i}|Step_Report|30002312|steps ${i}`).join('\n');
  roundtrip(s);
  assert.ok(encode(s).length < s.length * 0.5);
});


test('discovers alphabetic fields and keeps the v2 wire format', () => {
  const s = Array.from({ length: 400 }, (_, i) =>
    'INFO authentication succeeded for user' + String.fromCharCode(97 + i % 26, 97 + i % 17) + ' from internal gateway'
  ).join('\n');
  const packed = encode(s);
  assert.ok(packed.startsWith(HEADER));
  assert.ok(packed.length < s.length / 4);
  assert.equal(decode(packed), s);
});

test('shared affixes preserve Unicode, markers and short values through UTF-8', () => {
  const s = ['a😀b', 'a😃b', 'ab', 'aa~b', 'a🌟b', 'a~b', 'a𐀀b']
    .map(x => 'INFO request completed successfully for ' + x).join('\n').repeat(100);
  const packed = encode(s);
  assert.ok(packed.startsWith(HEADER));
  assert.equal(decode(Buffer.from(packed).toString()), s);
});
