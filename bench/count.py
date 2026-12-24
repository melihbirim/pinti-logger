import json
import sys
import tiktoken

enc = tiktoken.get_encoding(sys.argv[1])
total = [0] * 5

def show(name, counts):
    raw, main, adaptive, pr, new = counts
    print(f"| {name} | {raw:,} | {main:,} | {adaptive:,} | {pr:,} | {new:,} | {1-new/raw:.2%} |")

for line in sys.stdin:
    data = json.loads(line)
    counts = [len(enc.encode_ordinary(s)) for s in data['outputs']]
    assert len(counts) == 5
    show(data['name'][:-4], counts)
    total = [x + y for x, y in zip(total, counts)]
show('Total', total)
