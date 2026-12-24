#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
git show 7be7eba67efaa13d1b1844e3420030bb67c888ee:src/encode.js > "$tmp/baseline.mjs"
git show b11abb0b1c338c6f499d8bf0118c9347f13ca14f:src/encode.js > "$tmp/adaptive.mjs"
git show f6971091473ec830d9e47701cd94314d56bb0ae5:src/encode.js > "$tmp/pr.mjs"
mkdir "$tmp/logs"
while read -r hash file; do
  name=$(basename "$file" .log)
  curl -fsSL --retry 2 "https://raw.githubusercontent.com/logpai/loghub/master/$name/${name}_2k.log" -o "$tmp/$file"
done < bench/SHA256SUMS
(cd "$tmp" && sha256sum -c -) < bench/SHA256SUMS
node bench/run.mjs "$tmp/logs" "$tmp/baseline.mjs" "$tmp/adaptive.mjs" "$tmp/pr.mjs" > "$tmp/results"
for encoding in o200k_base cl100k_base; do
  echo "$encoding"
  python3 bench/count.py "$encoding" < "$tmp/results"
done
node bench/timing.mjs "$tmp/baseline.mjs" "$tmp/logs"
