import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import * as current from '../src/encode.js';
const old = await import(pathToFileURL(resolve(process.argv[2])));
const dir = process.argv[3];
for (const name of readdirSync(dir).filter(f => f.endsWith('.log')).sort()) {
  const bytes = readFileSync(resolve(dir, name));
  const raw = bytes.toString('utf8');
  const outputs = [raw];
  for (const engine of [old, current]) {
    const packed = engine.encode(raw);
    for (const reader of [old, current]) assert.deepEqual(Buffer.from(reader.decode(packed)), bytes, name);
    outputs.push(packed);
  }
  console.log(JSON.stringify({ name, outputs }));
}
