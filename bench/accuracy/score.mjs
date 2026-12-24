import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const rows = readFileSync(process.argv[2], 'utf8').trim().split('\n').map(line => JSON.parse(line));
const rates = [Number(process.argv[3] ?? 1), Number(process.argv[4] ?? 5)];
const names = ['OpenSSH', 'Apache', 'HDFS', 'HPC', 'Linux', 'Proxifier'];
assert.equal(rows.length, names.length * 3);
for (const version of ['raw', 'main', 'combined']) {
  const summary = { version, correct: 0, counts: 0, perfect: 0, input: 0, output: 0 };
  for (const name of names) {
    const row = rows.find(r => r.name === name && r.version === version);
    const fields = row.answer.trim().split('|').map(s => s.trim());
    const scores = row.gold.map((v, i) => Number(fields[i] === v));
    assert.deepEqual(scores, row.scores);
    assert.deepEqual(row.gold, rows.find(r => r.name === name && r.version === 'raw').gold);
    summary.correct += scores.reduce((a, b) => a + b, 0);
    summary.counts += scores[3];
    summary.perfect += Number(scores.every(Boolean));
    summary.input += row.input;
    summary.output += row.output;
  }
  summary.estimatedUSD = (summary.input * rates[0] + summary.output * rates[1]) / 1e6;
  console.log(JSON.stringify(summary));
}
