#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { encode, decode } from './encode.js';

const USAGE = `Usage: pinti [file...]      make logs compact for an LLM
       pinti -d [file...]   restore the original log
Reads standard input when no file is given.`;

const fail = message => { console.error(message); process.exit(1); };

let args;
try {
  args = parseArgs({ allowPositionals: true, options: { decode: { type: 'boolean', short: 'd' }, help: { type: 'boolean', short: 'h' } } });
} catch (e) { fail(`pinti: ${e.message}\n${USAGE}`); }
const { values, positionals: files } = args;
if (values.help) { console.log(USAGE); process.exit(0); }
if (!files.length && process.stdin.isTTY) fail(USAGE);

process.stdout.on('error', e => { if (e.code === 'EPIPE') process.exit(0); throw e; }); // e.g. pinti x | head

// ponytail: whole input in memory, so no live "tail -f"; stream in chunks if that is needed
let input;
try {
  const chunks = files.map(f => readFileSync(f));
  if (!files.length) for await (const chunk of process.stdin) chunks.push(chunk);
  input = Buffer.concat(chunks);
} catch (e) { fail(`pinti: ${e.message}`); }

let output;
if (values.decode) {
  // The notation is plain ASCII, so working byte by byte restores any encoding exactly.
  try { output = Buffer.from(decode(input.toString('latin1')), 'latin1'); } catch (e) { fail(`pinti: ${e.message}`); }
} else {
  let charset = 'utf8', text;
  try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(input); }
  catch { charset = 'latin1'; text = input.toString('latin1'); } // not UTF-8: keep the bytes as they are
  output = Buffer.from(encode(text), charset);
  if (process.stderr.isTTY && input.length) {
    const saved = Math.round(100 * (1 - output.length / input.length));
    console.error(`pinti: ${input.length} to ${output.length} bytes, ${saved}% smaller`);
  }
}
process.stdout.write(output);
