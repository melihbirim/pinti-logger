# Answer accuracy and cost sensitivity

We ran Qwen2.5-1.5B-Instruct Q4_K_M locally on the first 32 lines of each of six LogHub samples. Each log was sent once in each format with a fresh context, identical question and four independently graded fields. The first three fields test retrieval in log order. The fourth asks for a count of matching lines. The run covers 18 prompts, 24 fields per format and 192 log lines. This small test does not establish Claude accuracy or predict answer lengths on larger inputs.

## Measured tokens and estimated price

| Format | Correct fields | Correct counts | All four correct | Input | Output | Estimated USD | Hit 80 token cap |
|---|---:|---:|---:|---:|---:|---:|---:|
| raw | 9/24 | 0/6 | 0/6 | 11,119 | 215 | $0.012194 | 1 |
| main | 5/24 | 0/6 | 0/6 | 7,418 | 170 | $0.008268 | 0 |
| combined | 8/24 | 1/6 | 0/6 | 6,963 | 150 | $0.007713 | 0 |

Combined costs 36.75% less than raw and 6.71% less than main under these assumptions. Local inference incurred no API charges. The estimate applies [Haiku 4.5 list rates](https://platform.claude.com/docs/en/models/haiku-4-5/overview) of $1 per million input and $5 per million output to measured Qwen token counts. It includes the prompt, legend if emitted, chat framing and generated answer tokens excluding the terminal stop token. No caching, retry, local hardware or electricity costs are included. A different tokenizer or output length changes the total.

## Exact matches out of four

| Source | Raw | Main | Combined |
|---|---:|---:|---:|
| OpenSSH | 1 | 0 | 2 |
| Apache | 1 | 0 | 0 |
| HDFS | 2 | 2 | 1 |
| HPC | 1 | 1 | 2 |
| Linux | 2 | 0 | 1 |
| Proxifier | 2 | 2 | 2 |

See [individual answers](results.jsonl) for expected fields, generated text, scores and token counts. The scorer splits on vertical bars and trims whitespace. Wrong or missing fields score zero. It scores the first four positions only, including on truncated replies. Answers come from regular expressions over the raw text. No answers are included in the prompt. A repeated-message entry counts as one line.

## Reproduction

Use Node 24 with a full checkout of this branch. Main is pinned to 7be7eba (v0.1.3), combined to the code at 8adfe97. The optional local inference dependency is only for benchmarking. The script downloads about 1.1 GB of weights from [Qwen](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF) unless given an existing GGUF path. It verifies the model and log hashes. Greedy CPU generation uses four threads, a 4,096 token context and seed 11. Different hardware or libraries may change answers.

```sh
node bench/accuracy/score.mjs bench/accuracy/results.jsonl 1 5
npm install --no-save --package-lock=false node-llama-cpp@3.22.5
bash bench/accuracy/reproduce.sh > fresh.jsonl
node bench/accuracy/score.mjs fresh.jsonl 1 5
```

## Encoder CPU profile

This test uses all 16 LogHub samples from the [compression benchmark](../README.md), separate from the six short QA inputs. Node 24.24.0 sampled six passes over the combined encoder. Among 5,049 CPU samples, the cost function accounted for 1,187 and its regular expression for 389 (31.2% together). Map insertion and lookup in add accounted for 537 (10.6%), garbage collection for 449 (8.9%). These are self samples and can vary by machine.

Instrumenting one pass showed 528,365 cost calls scanning 9,076,395 UTF-16 code units. Discovery evaluated 4,633 candidate plans covering 100,314 row visits and built 382,723 candidate cells. The add helper ran 1,485,997 times. The encoder constructs values for candidates that it later discards and builds grouping maps even for constant columns. The original v0.1.3 groups digit-bearing fields directly. These encoding times exclude LLM inference, file reads and tiktoken.

## Speed experiment

One warm-up and five measured passes per variant were run in rotating order after inference stopped, using the same 16 files already in memory. Median elapsed time in milliseconds follows. Absolute times vary between runs.

| Version | Median ms |
|---|---:|
| v0.1.3 | 142 |
| Combined | 571 |
| Combined with a character scanner for cost estimation | 376 |
| Combined with fewer map lookups and constant columns skipped during partitioning | 625 |
| Both changes | 345 |

The scanner alone saved 34%. The grouping change alone was noisy and did not improve the median. Together they saved 39.6% versus combined. The three experimental variants produced identical encoded text to the combined encoder on every sample. The [experimental diff](speed.patch) contains both changes for inspection. It has not been applied to the package or validated outside this corpus.
