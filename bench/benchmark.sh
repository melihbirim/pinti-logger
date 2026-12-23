#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
git show 7be7eba67efaa13d1b1844e3420030bb67c888ee:src/encode.js > "$tmp/baseline.mjs"
mkdir "$tmp/logs"
while read -r hash file; do
  name=$(basename "$file" .log)
  curl -fsSL --retry 2 "https://raw.githubusercontent.com/logpai/loghub/master/$name/${name}_2k.log" -o "$tmp/$file"
done < bench/SHA256SUMS
(cd "$tmp" && sha256sum -c -) < bench/SHA256SUMS
node bench/run.mjs "$tmp/baseline.mjs" "$tmp/logs" > "$tmp/results"
for encoding in o200k_base cl100k_base; do
  echo "$encoding"
  python3 bench/count.py "$encoding" < "$tmp/results"
done
node bench/timing.mjs "$tmp/baseline.mjs" "$tmp/logs"
