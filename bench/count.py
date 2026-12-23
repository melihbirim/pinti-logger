import json, sys, tiktoken
enc = tiktoken.get_encoding(sys.argv[1])
total = [0]*3
def show(name, counts):
    raw, old, new = counts
    print(f"| {name} | {raw:,} | {old:,} | {new:,} | {1-new/raw:.2%} | {1-new/old:.2%} |")
for line in sys.stdin:
    data = json.loads(line)
    counts = [len(enc.encode_ordinary(s)) for s in data['outputs']]
    show(data['name'][:-4], counts)
    total = [x+y for x,y in zip(total,counts)]
show('Total', total)
