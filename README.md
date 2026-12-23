# pinti-logger

*Pinti* is Turkish for stingy. This tool is stingy with tokens: it rewrites logs into compact text that an LLM can read directly.

Each repeated sentence is written once as a template. After that, only the values that change are written. Nothing is lost, so the original log can be rebuilt exactly.

Before:

```text
2026-12-22T09:58:43 INFO order 101 accepted in 36 ms
2026-12-22T09:58:44 INFO order 102 accepted in 41 ms
2026-12-22T09:58:45 INFO order 103 accepted in 29 ms
```

After (a header line that explains the notation is left out here, and a log this short would come back unchanged):

```text
=1 2026-12-22T09:58:~ INFO order ~ accepted in ~ ms
1 43 101 36
1 44 102 41
1 45 103 29
```

## Results

Real public logs from [LogHub](https://github.com/logpai/loghub), [JetBrains CI builds repair](https://huggingface.co/datasets/JetBrains-Research/lca-ci-builds-repair) and [flaws.cloud CloudTrail](https://huggingface.co/datasets/odemzkolo/flaws-cloudtrail-security-qa), read by Claude Sonnet 5.6:

| Log | Fewer log tokens | Lower cost per question | Correct, raw | Correct, pinti |
|---|---|---|---|---|
| SSH server under attack, 6 windows of 600 lines | 65% | 60% | 29/30 | 30/30 |
| Hadoop job that lost its network, asked twice | 68% | 67% | 8/8 | 8/8 |
| 5 failed GitHub Actions builds, asked twice | 44% | 42% | 34/34 | 34/34 |
| AWS CloudTrail, 5 windows of 100 JSON events | 36% | 33% | 30/30 | 30/30 |

This is a small test, so read the accuracy as equal, not better. Costs are list price.

Good to know:

- The more a log repeats itself, the more you save. The five builds ranged from 21% to 65% lower cost. JSON events with random IDs, such as CloudTrail, save less.
- With prompt caching, follow-up questions on the same log are cheap either way, so most of the saving is on the first one.
- With Claude Haiku 4.5, answers got longer, so single questions on small logs can cost more than with raw logs.
- Logs that would not get smaller, such as very short ones, come back unchanged.
- It is for reading logs with an LLM. To store logs, plain zstd is simpler and nearly as small.

## Compared with codag-drain

[codag-drain](https://github.com/codag-megalith/codag-drain) summarizes a log: line counts, a few samples and value ranges. It gets smaller, but the original cannot be rebuilt. Same 17 logs as above, same questions, one run each with Claude Sonnet 5.6:

| | Raw | pinti | codag-drain |
|---|---|---|---|
| SSH attack | 29/30 | 30/30 | 16/30 |
| Hadoop network failure | 4/4 | 4/4 | 3/4 |
| CI builds | 17/17 | 17/17 | 17/17 |
| CloudTrail | 30/30 | 30/30 | 20/30 |
| **Correct** | **80/81** | **81/81** | **56/81** |
| **Total cost** | **$3.11** | **$1.62** | **$1.08** |

These questions ask for exact details (who, when, from where), which suits a lossless tool. codag-drain ran with default settings (commit fcdbbff), and is built for much larger logs than these. For an overview of a huge log, use codag-drain. When details matter, use pinti.

## Use from the command line

Needs Node.js 22 or newer. Runs on your machine and sends nothing anywhere.

```sh
npm install -g pinti-logger

pinti app.log > app.pinti             # compact
pinti -d app.pinti > app.log          # restore exactly
kubectl logs my-app | pinti | claude -p "Why did this fail?"
```

It reads the whole log before writing, so it does not work with a live `tail -f`. It does not hide secrets: check the log before sending it to an LLM.

## Use as a library

```js
import { encode, decode } from 'pinti-logger';

const compact = encode(rawLogText);
decode(compact) === rawLogText; // true
```

## Use with Pino (prototype)

Keeps your normal log as it is, and remembers the last 1,000 lines in memory, including debug lines you do not store. When an error is logged, you get those lines as one compact text, ready for an LLM.

```js
import { writeFileSync } from 'node:fs';
import pino from 'pino';
import { recorder } from 'pinti-logger/pino';

const log = pino({ level: 'debug' }, pino.multistream([
  { level: 'info', stream: process.stdout },
  { level: 'debug', stream: recorder({ onError: text => writeFileSync('last-error.pinti', text) }) },
]));
```

- Options: `lines` (default 1000) and `level`, the Pino level number that counts as an error (default 50).
- After each error it starts again from empty. If `onError` returns a promise, new errors are only remembered until it settles.
- `onError` can run often. If it calls a paid model, add your own limit.
- Debug lines can hold secrets. Pino's `redact` option also applies here.
- The lines are lost if the process is killed or crashes without logging an error.

## Use as a Cloudflare Worker

Clone this repo, then:

```sh
npx wrangler deploy
npx wrangler secret put ACCESS_KEY
curl --data-binary @app.log -H "Authorization: Bearer $KEY" https://<your-worker>/encode
```

The Worker stores nothing and refuses every call until `ACCESS_KEY` is set. Limit: 1 MB per call.

## Test

```sh
npm test
```

## License

MIT
