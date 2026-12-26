// Checks that the Rust port writes exactly what the original encoder writes, and restores it.
// cargo build --release --example batch && node compare.mjs [folder with logs] [seed]
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { encode } from './reference.js';

const [folder, seedText = '1'] = process.argv.slice(2);
const batch = fileURL => new URL(fileURL, import.meta.url).pathname;
function rust(texts, mode = 'encode') {
  const input = Buffer.concat(texts.flatMap(t => {
    const body = Buffer.from(t), size = Buffer.alloc(4);
    size.writeUInt32LE(body.length);
    return [size, body];
  }));
  const { status, stdout, stderr } = spawnSync(batch('./target/release/examples/batch'), [mode], { input, maxBuffer: 2 ** 31 });
  if (status) throw new Error(stderr.toString());
  if (mode === 'time') return stdout.toString().trim().split(' ').map(Number);
  const out = [];
  for (let i = 0; i < stdout.length;) {
    const size = stdout.readUInt32LE(i);
    out.push(stdout.toString('utf8', i + 4, i += 4 + size));
  }
  return out;
}
function check(name, texts) {
  const expected = texts.map(encode), got = rust(texts), back = rust(expected, 'decode');
  texts.forEach((text, i) => {
    if (got[i] !== expected[i]) throw new Error(`${name} ${i}: output differs for ${JSON.stringify(text.slice(0, 500))}`);
    if (back[i] !== text) throw new Error(`${name} ${i}: not restored: ${JSON.stringify(text.slice(0, 500))}`);
  });
  console.log(`${name}: ${texts.length} identical and restored, ${expected.filter((e, i) => e !== texts[i]).length} packed`);
}

let seed = Number(seedText);
const random = n => (seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) % n;
const pick = list => list[random(list.length)];
const make = (n, f) => Array.from({ length: n }, (_, i) => f(i));

const bits = ['a', 'b', 'user', '~', '~1', '~2', '1', '42', '1798061516028', '1798061517047', '=1', '=1 x2 ', '!', '!x', '#pintilogger/3', 'x3', ' ', '  ', '\t', '\r', '\v', '$&', '/', 'a/b', '"', '{', ':', 'é', 'ſ', 'K', '\u0085', '\u00a0', '\u180e', '\u2028', '\ufeff', '\u3000', '😀', '😃', '𐀀', '', '-', '.', ','];
check('mixed characters', make(20000, () => {
  const shapes = make(1 + random(4), () => make(random(9), () => pick(bits)));
  return make(random(60), () => pick(shapes).map(b => (random(4) ? b : pick(bits))).join(random(3) ? ' ' : '')).join('\n');
}));
const kinds = [
  i => 1798061510000 + i * 37, i => i * 7, i => `job_1445_${i % 3}_${i}`, i => `10.0.${i % 2}.${i}`, i => `2026-12-${20 + (i >> 5)}`,
  i => ['ada', 'bora', 'cem'][i % 3], i => ['~', '~1', 'x~2', '/a~/1'][i % 4], i => `/p/${i % 9}`, i => `${10 + i % 9}:${20 + i % 30}:${30 + i % 7}`,
  i => `a${'😀😃🌟'.slice(i % 3 * 2, i % 3 * 2 + 2)}b`, i => `container_${7000 + Math.floor(i / 40)}`, i => 'e'.repeat(i % 5 + 1), () => 'user', () => 'failed for',
];
check('random logs', make(3000, () => {
  const lines = make(1 + random(4), () => make(3 + random(8), () => [pick(kinds), pick([' ', ' ', '=', '":', ':', '/', '  ', '\t'])]));
  return make(120, i => pick(lines).map(([word, separator]) => word(i) + separator).join('')).join('\n');
}));
if (folder) {
  const logs = readdirSync(folder).sort().map(f => readFileSync(join(folder, f), 'utf8'));
  check('log files', logs);
  let best = Infinity;
  for (let n = 0; n < 7; n++) {
    const start = performance.now();
    logs.forEach(encode);
    best = Math.min(best, performance.now() - start);
  }
  const [encodeMs, decodeMs] = rust(logs, 'time');
  console.log(`best of 7: JavaScript encode ${best.toFixed(1)} ms, Rust encode ${encodeMs} ms, Rust decode ${decodeMs} ms`);
}
