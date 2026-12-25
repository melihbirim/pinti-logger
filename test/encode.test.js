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

test('each template says how many lines use it', () => {
  const day = d => Array.from({ length: 40 }, (_, i) => `2026-12-${d} order ${i} accepted by the shop`).join('\n');
  const rows = encode(`${day(22)}\n${day(23)}`).split('\n').slice(1), counts = [];
  for (const row of rows) {
    if (row[0] === '=') counts.push([Number(row.match(/^=\d+ x(\d+) /)[1]), 0]);
    else if (row[0] !== '!') counts.at(-1)[1]++;
  }
  assert.deepEqual(counts, [[40, 40], [40, 40]]);
});

test('blank lines stay blank, also at the end', () => {
  const s = Array.from({ length: 40 }, (_, i) => `order ${i} accepted by the shop\n`).join('\n') + '\n';
  roundtrip(s);
  assert.ok(encode(s).endsWith('1 39\n\n'));
  assert.ok(!encode(s).split('\n').includes('!'));
  assert.equal(decode(`${HEADER}\n!a\n!\n!`), 'a\n\n'); // written before blank lines stayed blank
});

test('still decodes format 2', () => {
  const header = '#pintilogger/2 "=N text" defines template N, "~" marks a slot; a later "=N" replaces it from there on. "N v1 v2" is a log line: template N with its slots filled in order. "!text" is a log line as is. Lines are in original order.';
  assert.equal(decode(`${header}\n=1 x2 order ~ done\n1 7\n!end`), 'x2 order 7 done\nend');
});

const many = (n, line) => Array.from({ length: n }, (_, i) => line(i)).join('\n');
const templates = text => encode(text).split('\n').filter(row => row[0] === '=');

test('lines that differ in a few words share one template', () => {
  const users = ['ada', 'bora', 'cem', 'deniz', 'ela', 'filiz', 'gul', 'hale', 'ece', 'jale'];
  const s = many(40, i => `INFO login failed for user ${users[i % 10]} because the password was wrong, attempt ${i}`);
  roundtrip(s);
  assert.deepEqual(templates(s), ['=1 x40 INFO login failed for user ~ because the password was wrong, attempt ~']);
});

test('lines that say different things keep their own template', () => {
  const s = many(80, i => (i % 2 ? `INFO order ${i} was accepted today` : `WARN disk ${i} is almost full`));
  roundtrip(s);
  assert.equal(templates(s).length, 2);
});

test('a value that repeats within a line is written once', () => {
  const s = many(40, i => `request ${i * 7} started, request ${i * 7} finished with code ${i}`);
  roundtrip(s);
  assert.deepEqual(templates(s), ['=1 x40 request ~ started, request ~1 finished with code ~']);
});

test('the leading digits of a timestamp are written once', () => {
  const s = many(200, i => `{"time":${1798061510000 + i * 13},"msg":"order accepted by the shop"}`);
  roundtrip(s);
  assert.match(templates(s)[0], /"time":17980615\d*~,/);
});

test('a shortened value that repeats within a line keeps its start', () => {
  const s = many(200, i => `start ${1798061510000 + i * 13} order accepted, logged at ${1798061510000 + i * 13} by shop`);
  roundtrip(s);
  assert.match(templates(s)[0], /start (\d+)~ .* at \1~1 by/);
});

test('the shared start of a value is written once, up to a natural break', () => {
  const s = many(60, i => `started container_1445_0020_01_${100 + i} for the job`);
  roundtrip(s);
  assert.deepEqual(templates(s), ['=1 x60 started container_1445_0020_01_~ for the job']);
});

test('random logs survive a round trip', () => {
  const pick = list => list[Math.floor(Math.random() * list.length)];
  const kinds = [
    i => String(1798061510000 + i * 37), i => String(i * 7), i => `job_1445_${i % 3}_${i}`, i => `10.0.${i % 2}.${i}`,
    i => `2026-12-${20 + (i >> 5)}`, i => ['ada', 'bora', 'cem'][i % 3], i => ['~', '~1', 'x~2', '/a~/1'][i % 4], i => `/p/${i % 9}`,
  ];
  for (let n = 0; n < 1000; n++) {
    const lines = Array.from({ length: 1 + (n % 4) }, () =>
      Array.from({ length: 3 + (n % 8) }, () => [pick([...kinds, () => 'user', () => 'failed for']), pick([' ', ' ', '=', '":', '/', '  ', '\t'])]));
    const s = many(120, i => pick(lines).map(([word, separator]) => word(i) + separator).join(''));
    assert.equal(decode(encode(s)), s);
  }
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

test('format 3 keeps digit suffixes unambiguous and joins variable clock fields', () => {
  const s = many(60, i => `INFO clock ${10+i}:${20+i}:${30+i} request ${i}x42 ends in ${i}x42`);
  const packed = encode(s);
  assert.match(packed, /\n1 10:20:30 /);
  assert.equal(decode(packed), s);
  assert.throws(() => decode(HEADER + '\n=1 x1 one ~ two ~\n1 a'), /missing value/);
});

test('format 2 suffix digits are literal', () => {
  const header = '#pintilogger/2 "=N text" defines template N, "~" marks a slot; a later "=N" replaces it from there on. "N v1 v2" is a log line: template N with its slots filled in order. "!text" is a log line as is. Lines are in original order.';
  assert.equal(decode(header + '\n=1 abc~42\n1 xyz'), 'abcxyz42');
});

test('repeated stack frames each get a template, even when there are many different ones', () => {
  const s = many(600, i => `\tat org.example.module${'abcdefghij'[i % 10]}.Handler${'klmnopqrst'[i % 50 / 5 | 0]}.run(Handler.java:${i % 50 + 100})`);
  const packed = encode(s);
  assert.ok(packed.length < s.length / 5, `${packed.length} of ${s.length}`);
  assert.equal(decode(packed), s);
});

test('a value that rarely changes is written in the template, not on every line', () => {
  const s = many(300, i => `2026-12-${10 + Math.floor(i / 100)} worker container_${7000 + Math.floor(i / 100)} finished step ${i}`);
  const packed = encode(s);
  assert.equal(packed.match(/^=1 x100 /gm).length, 3);
  assert.equal(decode(packed), s);
});

test('a short start shared by different values is not cut off them', () => {
  const s = many(200, i => `login from 1${10 + i % 89}.${i}.7.${i % 50} by a${'bcdefghijk'[i % 10]}${'lmnopqrstuv'[i % 11]} took ${i} ms`);
  const packed = encode(s);
  assert.match(packed, /^=1 x200 login from ~ by ~ took ~ ms$/m);
  assert.equal(decode(packed), s);
});
