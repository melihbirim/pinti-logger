# Format 3 benchmark

Each of the 16 [LogHub](https://github.com/logpai/loghub) 2k samples was encoded separately, including its original whitespace and line endings. The tables count complete documents including headers and definitions with tiktoken. Savings compare total combined output with raw tokens. The runtime uses a heuristic and has no tokenizer dependency.

The test compares v0.1.3 (7be7eba), adaptive discovery (b11abb0), PR #1 (f697109) and the current encoder, called combined here. All 32,000 lines round-tripped byte for byte in each version. The combined decoder also restored every earlier output. Older format 2 decoders cannot read format 3.

Combined output used 20.72% fewer o200k_base tokens than v0.1.3, 2.59% fewer than adaptive and 5.90% fewer than PR #1. PR #1 was smaller on HDFS, OpenStack and Thunderbird. The first combined version (8adfe97) used 596,979 tokens. The current one uses slightly more because it no longer cuts words and numbers where only a few characters would stay in the template: Claude Haiku 5.5 then misread IP addresses. Input token totals do not measure answer accuracy or total API spend.

On Node 22.21.0 the full corpus took 103 ms on v0.1.3, 350 ms on the combined encoder in JavaScript and 105 ms on the same encoder in Rust, which writes identical output (median of five alternating trials after warm-up, excluding I/O and tokenization).

## Reproduce

From a full checkout with Node 22+, Python 3, curl and sha256sum installed, run the following in a Python virtual environment.

```sh
python3 -m pip install tiktoken==0.14.0
bash bench/benchmark.sh
```

Downloads are temporary and checked against SHA-256 hashes. If upstream changes a sample, the benchmark stops. No log files are committed.

## o200k_base

| Sample | Raw | v0.1.3 | Adaptive | PR #1 | Combined | Saved vs raw |
|---|---:|---:|---:|---:|---:|---:|
| Android | 101,046 | 33,004 | 30,924 | 34,757 | 30,744 | 69.57% |
| Apache | 64,500 | 20,983 | 19,006 | 21,376 | 19,351 | 70.00% |
| BGL | 141,671 | 108,875 | 86,089 | 74,480 | 70,504 | 50.23% |
| HDFS | 96,898 | 62,540 | 52,065 | 49,323 | 49,644 | 48.77% |
| HPC | 45,422 | 32,269 | 24,322 | 28,234 | 25,873 | 43.04% |
| Hadoop | 128,687 | 35,324 | 26,619 | 29,814 | 26,614 | 79.32% |
| HealthApp | 72,555 | 35,691 | 31,358 | 35,116 | 31,355 | 56.78% |
| Linux | 86,361 | 34,608 | 21,971 | 31,197 | 23,138 | 73.21% |
| Mac | 110,735 | 70,560 | 62,970 | 61,315 | 59,872 | 45.93% |
| OpenSSH | 84,716 | 31,181 | 24,058 | 29,005 | 25,089 | 70.38% |
| OpenStack | 298,337 | 96,381 | 79,743 | 78,345 | 79,640 | 73.31% |
| Proxifier | 88,691 | 43,628 | 36,608 | 37,298 | 36,162 | 59.23% |
| Spark | 70,536 | 27,074 | 19,915 | 25,386 | 21,313 | 69.78% |
| Thunderbird | 130,560 | 52,215 | 41,720 | 38,648 | 39,977 | 69.38% |
| Windows | 86,625 | 34,887 | 28,604 | 31,671 | 30,520 | 64.77% |
| Zookeeper | 108,318 | 35,109 | 27,995 | 29,564 | 28,257 | 73.91% |
| Total | 1,715,658 | 754,329 | 613,967 | 635,529 | 598,053 | 65.14% |

## cl100k_base

| Sample | Raw | v0.1.3 | Adaptive | PR #1 | Combined | Saved vs raw |
|---|---:|---:|---:|---:|---:|---:|
| Android | 100,086 | 32,871 | 30,855 | 34,659 | 30,639 | 69.39% |
| Apache | 65,360 | 20,996 | 19,030 | 21,387 | 19,366 | 70.37% |
| BGL | 143,532 | 108,896 | 86,418 | 74,540 | 70,587 | 50.82% |
| HDFS | 96,790 | 62,326 | 51,715 | 49,105 | 49,329 | 49.04% |
| HPC | 45,241 | 32,240 | 24,302 | 28,214 | 25,853 | 42.85% |
| Hadoop | 132,034 | 35,393 | 26,711 | 29,858 | 26,690 | 79.79% |
| HealthApp | 73,834 | 35,685 | 31,362 | 35,111 | 31,371 | 57.51% |
| Linux | 85,452 | 34,528 | 21,862 | 31,146 | 23,036 | 73.04% |
| Mac | 110,501 | 70,397 | 62,867 | 61,160 | 59,712 | 45.96% |
| OpenSSH | 84,121 | 31,169 | 24,060 | 29,005 | 25,066 | 70.20% |
| OpenStack | 295,242 | 96,197 | 79,690 | 78,388 | 79,620 | 73.03% |
| Proxifier | 90,678 | 43,908 | 36,763 | 37,475 | 36,324 | 59.94% |
| Spark | 70,491 | 27,072 | 19,989 | 25,387 | 21,312 | 69.77% |
| Thunderbird | 130,023 | 53,042 | 41,730 | 38,648 | 39,981 | 69.25% |
| Windows | 87,734 | 34,886 | 28,616 | 31,671 | 30,523 | 65.21% |
| Zookeeper | 108,915 | 35,149 | 28,052 | 29,619 | 28,322 | 74.00% |
| Total | 1,720,034 | 754,755 | 614,022 | 635,373 | 597,731 | 65.25% |

## Token budget

`--max-tokens` was checked on the 35 failed GitHub Actions builds of [LogDx-CI](https://github.com/eyuansu62/LogDx). Each comes with a list of facts that explain the failure. The table shows the average share of the critical ones still in the text, ignoring color codes. The line choice was tuned on the dev, v2/dev and stress sets (14 builds). These are the other 21:

| Token budget | End of the raw log | `--max-tokens` | Builds better | Builds worse |
|---:|---:|---:|---:|---:|
| 3,000 | 48% | 77% | 9 | 2 |
| 6,000 | 69% | 82% | 5 | 2 |
| 12,000 | 76% | 90% | 5 | 2 |
| 20,000 | 82% | 93% | 4 | 1 |

The raw log was cut to the budget with o200k_base. pinti used its own estimate and stayed 7% or more below the budget every time.

Two fixes came after the first look at these 21 builds, so they are not fully unseen: `FAIL`, as Go prints it, counts as an error, and so do error words right after a color code.

### Does a model find the cause?

Six of the 21 builds were picked at random. For each, one Claude Haiku 5.5 agent read the `--max-tokens 6000` text and another read the end of the raw log, cut to the same number of tokens. This ran before the color code fix.

| Build | `--max-tokens 6000` | End of the raw log |
|---|---|---|
| Next.js, push denied | found | found |
| Node.js, debugger timeout | found | found |
| Hibernate, failed test | found | not found |
| Airflow, 3 TypeScript errors | found | not found |
| Rust, assembly test | found | only the test name |
| CPython, Tcl emoji test | partly | partly, with line numbers |
| **Cause found** | **5 of 6** | **2 of 6** |

This is one run on six builds. The answers were compared with the benchmark's answer key by someone who knew which text each came from. In the CPython log the reader did not see that the line numbers were among the packed values.
