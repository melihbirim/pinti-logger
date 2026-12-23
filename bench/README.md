# LogHub benchmark

Each of the 16 [LogHub](https://github.com/logpai/loghub) 2k samples was encoded as a separate document. All 32,000 lines were included. Counts include headers, definitions, whitespace and original line endings. Each decoder restored both versions of every file byte for byte. Totals are weighted by token count. The comparison uses v0.1.3 at 7be7eba as the baseline.

The runtime uses a heuristic to choose templates. The tables use actual tiktoken counts for the full output. They measure log content only. They do not measure chat framing, cached tokens, response quality, API prices or Claude token counts. Shared prefixes can split identifiers across definitions and rows. Check downstream answer quality before relying on the previous Claude results.

With Node 24.24.0, the median time to encode the full corpus was 215.2 ms for v0.1.3 and 908.1 ms for adaptive discovery (one warm-up and five timed passes per encoder, alternating order, excluding I/O and tokenization).

## Reproduce

From a full checkout with Node 22+, Python 3, curl and sha256sum installed, run the following in a Python virtual environment.

```sh
python3 -m pip install tiktoken==0.14.0
bash bench/benchmark.sh
```

Downloads are temporary and checked against SHA-256 hashes. If upstream changes a sample, the benchmark stops. No log files are committed.

## o200k_base

| Sample | Raw | v0.1.3 | Adaptive | Saved vs raw | Saved vs v0.1.3 |
|---|---:|---:|---:|---:|---:|
| Android | 101,046 | 33,004 | 30,924 | 69.40% | 6.30% |
| Apache | 64,500 | 20,983 | 19,006 | 70.53% | 9.42% |
| BGL | 141,671 | 108,875 | 86,089 | 39.23% | 20.93% |
| HDFS | 96,898 | 62,540 | 52,065 | 46.27% | 16.75% |
| HPC | 45,422 | 32,269 | 24,322 | 46.45% | 24.63% |
| Hadoop | 128,687 | 35,324 | 26,619 | 79.31% | 24.64% |
| HealthApp | 72,555 | 35,691 | 31,358 | 56.78% | 12.14% |
| Linux | 86,361 | 34,608 | 21,971 | 74.56% | 36.51% |
| Mac | 110,735 | 70,560 | 62,970 | 43.13% | 10.76% |
| OpenSSH | 84,716 | 31,181 | 24,058 | 71.60% | 22.84% |
| OpenStack | 298,337 | 96,381 | 79,743 | 73.27% | 17.26% |
| Proxifier | 88,691 | 43,628 | 36,608 | 58.72% | 16.09% |
| Spark | 70,536 | 27,074 | 19,915 | 71.77% | 26.44% |
| Thunderbird | 130,560 | 52,215 | 41,720 | 68.05% | 20.10% |
| Windows | 86,625 | 34,887 | 28,604 | 66.98% | 18.01% |
| Zookeeper | 108,318 | 35,109 | 27,995 | 74.15% | 20.26% |
| Total | 1,715,658 | 754,329 | 613,967 | 64.21% | 18.61% |

## cl100k_base

| Sample | Raw | v0.1.3 | Adaptive | Saved vs raw | Saved vs v0.1.3 |
|---|---:|---:|---:|---:|---:|
| Android | 100,086 | 32,871 | 30,855 | 69.17% | 6.13% |
| Apache | 65,360 | 20,996 | 19,030 | 70.88% | 9.36% |
| BGL | 143,532 | 108,896 | 86,418 | 39.79% | 20.64% |
| HDFS | 96,790 | 62,326 | 51,715 | 46.57% | 17.02% |
| HPC | 45,241 | 32,240 | 24,302 | 46.28% | 24.62% |
| Hadoop | 132,034 | 35,393 | 26,711 | 79.77% | 24.53% |
| HealthApp | 73,834 | 35,685 | 31,362 | 57.52% | 12.11% |
| Linux | 85,452 | 34,528 | 21,862 | 74.42% | 36.68% |
| Mac | 110,501 | 70,397 | 62,867 | 43.11% | 10.70% |
| OpenSSH | 84,121 | 31,169 | 24,060 | 71.40% | 22.81% |
| OpenStack | 295,242 | 96,197 | 79,690 | 73.01% | 17.16% |
| Proxifier | 90,678 | 43,908 | 36,763 | 59.46% | 16.27% |
| Spark | 70,491 | 27,072 | 19,989 | 71.64% | 26.16% |
| Thunderbird | 130,023 | 53,042 | 41,730 | 67.91% | 21.33% |
| Windows | 87,734 | 34,886 | 28,616 | 67.38% | 17.97% |
| Zookeeper | 108,915 | 35,149 | 28,052 | 74.24% | 20.19% |
| Total | 1,720,034 | 754,755 | 614,022 | 64.30% | 18.65% |

