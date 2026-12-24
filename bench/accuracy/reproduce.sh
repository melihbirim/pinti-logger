#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
git show 7be7eba67efaa13d1b1844e3420030bb67c888ee:src/encode.js > "$tmp/main.mjs"
mkdir "$tmp/logs"
for name in OpenSSH Apache HDFS HPC Linux Proxifier; do
  curl -fsSL --retry 2 "https://raw.githubusercontent.com/logpai/loghub/master/$name/${name}_2k.log" -o "$tmp/logs/$name.log"
done
weights=${1:-"$tmp/model.gguf"}
if [[ $# == 0 ]]; then
  curl -fsSL --retry 2 https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf -o "$weights"
fi
echo "6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e  $weights" | sha256sum -c - >&2
node bench/accuracy/run.mjs "$tmp/logs" "$tmp/main.mjs" "$weights"
