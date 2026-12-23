import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as combined from '../../src/encode.js';

const [directory, baseline, weights] = process.argv.slice(2);
const main = await import(pathToFileURL(resolve(baseline)));

// Each pattern captures the first answer on the first matching line and
// the next two on the last matching line. Count matching lines separately.
const tasks = {
 OpenSSH:[/Failed password for (?:invalid user )?(\S+) from (\S+) port (\d+)/,'Failed password','username','source IP','source port'],
 Apache:[/\[\w+ \w+ \d+ (\S+) \d+\] \[notice\] jk2_init\(\) Found child (\d+) in scoreboard slot (\d+)/,'Found child','time HH:MM:SS','child ID','scoreboard slot'],
 HDFS:[/^\d+ (\d+) \d+ .*PacketResponder (\d+) for block (blk_-?\d+) terminating/,'PacketResponder terminating','time (second numeric field)','responder number','block ID including blk_'],
 HPC:[/^\d+ (node-\d+) .*state_change.unavailable (\d+) .*HWID=(\d+)/,'state_change.unavailable','node name including node-','epoch timestamp','HWID number'],
 Linux:[/^\w+ +\d+ (\S+) .*\[(\d+)\]: authentication failure; .*rhost=(\S+)/,'authentication failure','time HH:MM:SS','process ID','rhost'],
 Proxifier:[/^\[\S+ (\S+)\] (\S+) - (\S+) open through proxy/,'open through proxy','time HH:MM:SS','executable name','destination host:port']
};

const hashes = readFileSync(new URL('../SHA256SUMS', import.meta.url), 'utf8');
const cases = [];
for (const [name, [pattern, event, a, b, c]] of Object.entries(tasks)) {
  const bytes = readFileSync(resolve(directory, name + '.log'));
  const hash = createHash('sha256').update(bytes).digest('hex');
  if (!hashes.includes(hash + '  logs/' + name + '.log')) throw Error('Input changed: ' + name);
  const raw = bytes.toString('utf8').split('\n').slice(0, 32).join('\n');
  const hits = raw.split('\n').map(line => line.match(pattern)).filter(Boolean);
  const gold = [hits[0][1], hits.at(-1)[2], hits.at(-1)[3], String(hits.length)];
  const q = `Consider only ${event} events. In log order, what is the ${a} of the FIRST matching event, the ${b} of the LAST matching event, the ${c} of the LAST matching event, and the number of matching log lines (count a message repeated N times entry as one line)? Return just four values separated by | in that order. No labels or explanation.`;
  for (const [version, log] of Object.entries({ raw, main: main.encode(raw), combined: combined.encode(raw) })) {
    const prompt = '<|im_start|>system\nYou are a log analyst. Use only the supplied log. Follow its compression legend if present. Return exact values.<|im_end|>\n<|im_start|>user\n' + log + '\n\n' + q + '<|im_end|>\n<|im_start|>assistant\n';
    cases.push({ name, version, gold, prompt });
  }
}

if (!weights) {
  for (const item of cases) console.log(JSON.stringify(item));
  process.exit(0);
}
const { getLlama } = await import('node-llama-cpp');
const llama = await getLlama({ gpu: false, build: 'never' });
const model = await llama.loadModel({ modelPath: resolve(weights) });
const ctx = await model.createContext({ contextSize: 4096, threads: 4 });
const seq = ctx.getSequence();
for (const { name, version, gold, prompt } of cases) {
  await seq.clearHistory();
  const tokens = model.tokenize(prompt, true), out = [];
  if (tokens.length > 4000) throw Error('Context overflow: ' + name);
  const t = performance.now();
  for await (const token of seq.evaluate(tokens, { temperature: 0, seed: 11 })) {
    out.push(token);
    if (out.length >= 80) break;
  }
  const answer = model.detokenize(out);
  const fields = answer.trim().split('|').map(s => s.trim());
  const scores = gold.map((v, i) => Number(fields[i] === v));
  console.log(JSON.stringify({
    name, start: 0, version, gold, answer, scores, input: tokens.length, output: out.length,
    ms: Math.round(performance.now() - t)
  }));
}
await ctx.dispose();
await model.dispose();
await llama.dispose();
