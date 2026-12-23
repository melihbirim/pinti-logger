# Format 3 benchmark

Each of the 16 [LogHub](https://github.com/logpai/loghub) 2k samples was encoded separately, including its original whitespace and line endings. The tables count complete documents including headers and definitions with tiktoken. Savings compare total combined output with raw tokens. The runtime uses a heuristic and has no tokenizer dependency.

The test compares v0.1.3 (7be7eba), adaptive discovery (b11abb0), PR #1 (f697109) and the combined implementation. All 32,000 lines round-tripped byte for byte in each version. The combined decoder also restored every earlier output. Older format 2 decoders cannot read format 3.

Combined output used 20.86% fewer o200k_base tokens than v0.1.3, 2.77% fewer than adaptive and 6.07% fewer than PR #1. PR #1 was smaller on HDFS, OpenStack and Thunderbird. Input token totals do not measure answer accuracy or total API spend.

On Node 24.24.0 the full corpus took 180.5 ms on v0.1.3 and 724.9 ms on the combined encoder (median of five alternating trials after warm-up, excluding I/O and tokenization).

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
| Android | 101,046 | 33,004 | 30,924 | 34,757 | 31,010 | 69.31% |
| Apache | 64,500 | 20,983 | 19,006 | 21,376 | 19,021 | 70.51% |
| BGL | 141,671 | 108,875 | 86,089 | 74,480 | 71,934 | 49.22% |
| HDFS | 96,898 | 62,540 | 52,065 | 49,323 | 50,430 | 47.96% |
| HPC | 45,422 | 32,269 | 24,322 | 28,234 | 24,350 | 46.39% |
| Hadoop | 128,687 | 35,324 | 26,619 | 29,814 | 26,812 | 79.16% |
| HealthApp | 72,555 | 35,691 | 31,358 | 35,116 | 31,655 | 56.37% |
| Linux | 86,361 | 34,608 | 21,971 | 31,197 | 21,812 | 74.74% |
| Mac | 110,735 | 70,560 | 62,970 | 61,315 | 60,594 | 45.28% |
| OpenSSH | 84,716 | 31,181 | 24,058 | 29,005 | 24,170 | 71.47% |
| OpenStack | 298,337 | 96,381 | 79,743 | 78,345 | 79,776 | 73.26% |
| Proxifier | 88,691 | 43,628 | 36,608 | 37,298 | 36,525 | 58.82% |
| Spark | 70,536 | 27,074 | 19,915 | 25,386 | 20,251 | 71.29% |
| Thunderbird | 130,560 | 52,215 | 41,720 | 38,648 | 41,821 | 67.97% |
| Windows | 86,625 | 34,887 | 28,604 | 31,671 | 28,757 | 66.80% |
| Zookeeper | 108,318 | 35,109 | 27,995 | 29,564 | 28,061 | 74.09% |
| Total | 1,715,658 | 754,329 | 613,967 | 635,529 | 596,979 | 65.20% |

## cl100k_base

| Sample | Raw | v0.1.3 | Adaptive | PR #1 | Combined | Saved vs raw |
|---|---:|---:|---:|---:|---:|---:|
| Android | 100,086 | 32,871 | 30,855 | 34,659 | 30,943 | 69.08% |
| Apache | 65,360 | 20,996 | 19,030 | 21,387 | 19,045 | 70.86% |
| BGL | 143,532 | 108,896 | 86,418 | 74,540 | 72,229 | 49.68% |
| HDFS | 96,790 | 62,326 | 51,715 | 49,105 | 50,080 | 48.26% |
| HPC | 45,241 | 32,240 | 24,302 | 28,214 | 24,330 | 46.22% |
| Hadoop | 132,034 | 35,393 | 26,711 | 29,858 | 26,904 | 79.62% |
| HealthApp | 73,834 | 35,685 | 31,362 | 35,111 | 31,659 | 57.12% |
| Linux | 85,452 | 34,528 | 21,862 | 31,146 | 21,703 | 74.60% |
| Mac | 110,501 | 70,397 | 62,867 | 61,160 | 60,491 | 45.26% |
| OpenSSH | 84,121 | 31,169 | 24,060 | 29,005 | 24,176 | 71.26% |
| OpenStack | 295,242 | 96,197 | 79,690 | 78,388 | 79,723 | 73.00% |
| Proxifier | 90,678 | 43,908 | 36,763 | 37,475 | 36,680 | 59.55% |
| Spark | 70,491 | 27,072 | 19,989 | 25,387 | 20,325 | 71.17% |
| Thunderbird | 130,023 | 53,042 | 41,730 | 38,648 | 41,836 | 67.82% |
| Windows | 87,734 | 34,886 | 28,616 | 31,671 | 28,769 | 67.21% |
| Zookeeper | 108,915 | 35,149 | 28,052 | 29,619 | 28,118 | 74.18% |
| Total | 1,720,034 | 754,755 | 614,022 | 635,373 | 597,011 | 65.29% |
