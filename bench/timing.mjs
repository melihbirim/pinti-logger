import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as current from '../src/encode.js';
const old = await import(pathToFileURL(resolve(process.argv[2])));
const dir = process.argv[3];
const inputs = readdirSync(dir).filter(f => f.endsWith('.log')).sort()
  .map(name => readFileSync(resolve(dir, name), 'utf8'));
const engines = [old, current];
const times = [[], []];
for (let run = 0; run <= 5; run++) {
  for (const index of run % 2 ? [1, 0] : [0, 1]) {
    const start = performance.now();
    for (const input of inputs) engines[index].encode(input);
    if (run) times[index].push(performance.now() - start);
  }
}
for (const t of times) console.log(t.sort((a, b) => a - b)[2].toFixed(1), 'ms median');
