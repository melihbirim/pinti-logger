import test from 'node:test';
import assert from 'node:assert/strict';
import { encode, decode } from '../src/encode.js';
import * as reference from '../rust/reference.js';

const random = n => Math.floor(Math.random() * n);
const pick = list => list[random(list.length)];
const make = (n, f) => Array.from({ length: n }, (_, i) => f(i));

test('writes exactly what the original encoder writes', () => {
  const kinds = [
    i => 1798061510000 + i * 37, i => i * 7, i => `job_1445_${i % 3}_${i}`, i => `10.0.${i % 2}.${i}`, i => `2026-12-${20 + (i >> 5)}`,
    i => ['ada', 'bora', 'cem'][i % 3], i => ['~', '~1', 'x~2', '/a~/1'][i % 4], i => `${10 + i % 9}:${20 + i % 30}:${30 + i % 7}`,
    i => `a${['😀', '😃', '\ud800', 'é', '\u00a0', '\ufeff'][i % 6]}b`, () => 'user', () => 'failed for',
  ];
  for (let n = 0; n < 500; n++) {
    const lines = make(1 + random(4), () => make(1 + random(8), () => [pick(kinds), pick([' ', ' ', '=', '":', ':', '/', '  ', '\t'])]));
    const text = make(random(150), i => pick(lines).map(([word, separator]) => word(i) + separator).join('')).join('\n');
    const packed = encode(text);
    assert.equal(packed, reference.encode(text));
    assert.equal(decode(packed), text);
  }
});

test('works again after a very large text', () => {
  const large = make(120_000, i => `INFO order ${i} accepted for customer c${i % 977} in ${i % 90} ms`).join('\n');
  assert.equal(decode(encode(large)), large);
  const small = large.slice(0, 5000);
  assert.equal(encode(small), reference.encode(small));
});
