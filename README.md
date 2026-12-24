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
=1 x3 2026-12-22T09:58:~ INFO order ~ accepted in ~ ms
1 43 101 36
1 44 102 41
1 45 103 29
```

`x3` says three lines use that template, so a model can count events without missing a repeat far below. Similar lines, such as the same message for different users, share one template. The part that all values start with, such as `container_1445_~`, stays in the template too. A slot written `~2` repeats value 2 of the same line.

## Combined format 3 benchmark

This branch writes format 3 and reads formats 2 and 3. Older format 2 readers need upgrading before they can read new files. The encoder learns which fields change within groups of similarly structured lines and compares candidate templates using a token estimate. Slots may include only the changing part of a field.

Across 32,000 LogHub lines the combined encoder used 596,979 o200k_base tokens, down from 754,329 on v0.1.3. Encoding the corpus took 725 ms versus 181 ms on the same machine. These totals were measured at commit 8adfe97. Since then repeated stack frames get their own templates, and values are no longer cut where only a few characters would stay in the template, because Claude Haiku 5.5 then misread IP addresses. On 8 of the 16 samples that makes 273,048 tokens instead of 270,333. See the [four-way benchmark](bench/README.md) for per-file results and reproduction instructions. Run from this checkout to test the new code.

## Earlier format 2 results

Real public logs from [LogHub](https://github.com/logpai/loghub), [JetBrains CI builds repair](https://huggingface.co/datasets/JetBrains-Research/lca-ci-builds-repair) and [flaws.cloud CloudTrail](https://huggingface.co/datasets/odemzkolo/flaws-cloudtrail-security-qa), read by Claude Sonnet 5.6:

| Log | Fewer log tokens | Lower cost per question | Correct, raw | Correct, pinti |
|---|---|---|---|---|
| SSH server under attack, 6 windows of 600 lines | 65% | 60% | 29/30 | 30/30 |
| Hadoop job that lost its network, asked twice | 68% | 67% | 8/8 | 8/8 |
| 5 failed GitHub Actions builds, asked twice | 44% | 42% | 34/34 | 34/34 |
| AWS CloudTrail, 5 windows of 100 JSON events | 36% | 33% | 30/30 | 30/30 |

This is a small test, so read the accuracy as equal, not better. Costs are list price. These accuracy and cost measurements apply to format 2. The combined encoder has not been evaluated on these questions.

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

Keeps your normal log as it is, and remembers the last 1,000 lines in memory, including debug lines you do not store. Shortly after an error is logged, you get those lines as one compact text, ready for an LLM.

```js
import { writeFileSync } from 'node:fs';
import pino from 'pino';
import { recorder } from 'pinti-logger/pino';

const log = pino({ level: 'debug' }, pino.multistream([
  { level: 'info', stream: process.stdout },
  { level: 'debug', stream: recorder({ onError: text => writeFileSync('last-error.pinti', text) }) },
]));
```

- Options: `lines` (default 1000), `level`, the Pino level number that counts as an error (default 50), and `wait`, how many milliseconds to keep recording after an error (default 100). Apps often log which request failed just after the error itself.
- If the app exits during the wait, `onError` runs at exit. Only synchronous work, such as `writeFileSync`, finishes there.
- Each delivery clears the buffer. Independent errors can start overlapping deliveries. Logs from inside the callback are buffered without triggering another delivery. Call `await destination.end()` on the recorder during graceful shutdown to flush a pending error and wait for in-flight callbacks.
- `onError` can run often. If it calls a paid model, add your own limit.
- Debug lines can hold secrets. Pino's `redact` option also applies here.
- The lines are lost if the process is killed by a signal or crashes without logging an error.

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
