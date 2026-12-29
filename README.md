# pinti-logger

**Keep your logger. Give your LLM the whole log for about a third of the tokens, with nothing lost.**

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

PintiLogger writes format 3 and reads formats 2 and 3. Older format 2 readers need upgrading before they can read new files. The encoder learns which fields change within groups of similarly structured lines and compares candidate templates using a token estimate. Slots may include only the changing part of a field.

Across 32,000 LogHub lines the combined encoder used 598,053 o200k_base tokens, down from 754,329 on v0.1.3. Encoding the corpus took 105 ms, about the same as v0.1.3 and 3.3 times faster than the same encoder written in JavaScript. See the [four-way benchmark](bench/README.md) for per-file results and reproduction instructions.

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
- With Claude Haiku 5.5, 100 CloudTrail events cost an estimated 2.4 times more packed than raw (output priced at 5 times input): the answers were right, but it wrote 16,900 to 21,400 tokens instead of 2,600 to 3,900. Use Sonnet for JSON events like these, or send Haiku the raw log.
- With Claude Haiku 4.5, answers got longer, so single questions on small logs can cost more than with raw logs.
- Logs that would not get smaller, such as very short ones, come back unchanged.
- It is for reading logs with an LLM. To store logs, plain zstd is simpler and nearly as small.

## Compared with other tools

The same 16 LogHub logs (32,000 lines), each tool run offline on one machine. Tokens are o200k_base:

| Tool | Fewer tokens | Logs restored exactly | Time |
|---|---|---|---|
| **pinti** | **65%** | **16 of 16** | **103 ms** |
| [logzip](https://pypi.org/project/logzip/) 2.2.0, lossless mode, 128 entries, 2 passes | 37% | 1 of 16 | 274 ms |
| logzip 2.2.0, lossless mode, 512 entries, 3 passes | 42% | 1 of 16 | 404 ms |
| [headroom](https://pypi.org/project/headroom-ai/) 0.46.0 | 51% | drops lines | 5,354 ms |
| [codag-drain](https://github.com/codag-megalith/codag-drain) | 91% | summary only | 594 ms |
| [logpare](https://www.npmjs.com/package/logpare) 0.1.0, detailed | 97% | summary only | 480 ms |

Six more logs came back from logzip with only their Windows line endings changed. Others lost values: `sshd[24200]` came back as `sshd[PID]`.

Claude Sonnet 5.6 then answered 8 exact questions about 600 lines of an SSH attack:

| | Log tokens | Correct |
|---|---|---|
| Raw | 25,552 | 8/8 |
| **pinti** | **7,943** | **8/8** |
| logzip | 15,131 | 6/8 |
| codag-drain | 2,494 | 1/8 |
| headroom | 2,523 | 0/8 |
| logpare | 968 | 0/8 |

This is one run on one log, and exact questions favor lossless tools. headroom can also fetch dropped lines on request, which was not tested. For a quick overview of a huge log, a summary tool is smaller.

## Compared with codag-drain

[codag-drain](https://github.com/codag-megalith/codag-drain) summarizes a log: line counts, a few samples and value ranges. It gets smaller, but the original cannot be rebuilt. Same 17 logs and questions as in the format 2 results, one run each with Claude Sonnet 5.6:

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

Is the log too long for the model? Give a token budget:

```sh
pinti --max-tokens 6000 build.log | claude -p "Why did this build fail?"
```

A log that fits is packed whole. From a longer one, pinti keeps the end and the lines around errors, and marks every gap, such as `[pinti: lines 57 to 1290 left out]`. A note at the top says how many lines were kept and how many that look like errors were not. `pinti -d` then restores only the kept lines and these notes, so keep the original log. The budget is an estimate: against OpenAI's o200k_base tokenizer it stayed 7% or more below the limit, but other models count differently.

It reads the whole log before writing, so it does not work with a live `tail -f`. It does not hide secrets: check the log before sending it to an LLM.

## Use as a library

```js
import { encode, decode } from 'pinti-logger';

const compact = encode(rawLogText);
decode(compact) === rawLogText; // true
```

With a token budget, as with `--max-tokens` above:

```js
import { fit } from 'pinti-logger/fit';

const prompt = fit(rawLogText, 6000); // may leave lines out, and says which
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

## Use with Winston

The same recorder as a Winston transport. `level` is a level name here, `error` by default.

```js
import winston from 'winston';
import { recorder } from 'pinti-logger/winston';

const rec = recorder({ level: 'warn', onError: text => console.log(text) });
const log = winston.createLogger({
  level: 'debug',
  format: winston.format.combine(winston.format.errors({ stack: true }), winston.format.timestamp(), winston.format.json()),
  transports: [new winston.transports.Console({ level: 'warn' }), rec],
});
```

- The options and limits are the same as for Pino, and so is the Lambda setup below: create both inside the handler and call `await rec.end()` in `finally`.
- After `end()` the recorder is detached from the logger, so create a new one to record again.
- Set `level: 'debug'` on the logger itself. The recorder never sees lines below that level.

## Use in AWS Lambda

Log at debug level as in development, but only pay for it when a call fails. The debug lines stay in memory. A successful call drops them, a failed one writes them all as one packed text.

```js
import pino from 'pino';
import { recorder } from 'pinti-logger/pino';

export async function handler(event, context) {
  const rec = recorder({ level: 40, onError: text => console.log(text) });
  const log = pino({ level: 'debug', base: { requestId: context.awsRequestId } }, pino.multistream([
    { level: 'warn', stream: process.stdout }, // stays normal JSON, for search and alarms
    { level: 'debug', stream: rec },
  ]));
  // Lambda kills the process on timeout, so write the lines shortly before that.
  const timer = setTimeout(() => log.warn('about to time out'), context.getRemainingTimeInMillis() - 500);
  try {
    return await login(event, log); // your code
  } catch (err) {
    log.error(err);
    throw err;
  } finally {
    clearTimeout(timer);
    await rec.end();
  }
}
```

- Create the recorder inside the handler. Lambda reuses the process, so a shared one also holds lines from earlier calls.
- `level: 40` makes warnings trigger it too, such as a wrong password. Use 50 for errors only.
- It pays off from about 20 lines per call. In a simulation, 50 debug lines shrank by 64%; 12 lines did not shrink at all.
- The lines are lost if Lambda runs out of memory, or if code blocks the event loop until the timeout.
- Each function only keeps its own lines. Successful calls write nothing, so log what you must keep, such as an audit event, separately.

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

The encoder is written in Rust and runs as WebAssembly, so there is nothing to compile when you install it. After changing `rust/src`, run `npm run build`. The tests compare it with the original JavaScript encoder in `rust/reference.js`.

## License

MIT
