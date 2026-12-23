import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import * as current from '../src/encode.js';
const [dir, ...paths] = process.argv.slice(2);
const engines = await Promise.all(paths.map(p => import(pathToFileURL(resolve(p)))));
engines.push(current);
for (const name of readdirSync(dir).filter(f => f.endsWith('.log')).sort()) {
  const bytes = readFileSync(resolve(dir, name));
  const raw = bytes.toString('utf8');
  const outputs = [raw];
  for (const engine of engines) {
    const packed = engine.encode(raw);
    assert.deepEqual(Buffer.from(engine.decode(packed)), bytes, name);
    assert.deepEqual(Buffer.from(current.decode(packed)), bytes, name);
    outputs.push(packed);
  }
  console.log(JSON.stringify({ name, outputs }));
}
