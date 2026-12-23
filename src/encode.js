const TOKEN = /[^\s|=,;:()[\]{}"']+/g;
const MAGIC = '#pintilogger/';
export const HEADER =
  MAGIC +
  '2 "=N text" defines template N, "~" marks a slot; a later "=N" replaces it from there on. ' +
  '"N v1 v2" is a log line: template N with its slots filled in order. ' +
  '"!text" is a log line as is. Lines are in original order.';

// A cheap estimate for comparing partitions without a tokenizer dependency.
// Numeric runs usually cost one token per three digits, even after a space.
function cost(text) {
  let n = 0;
  const parts = /[0-9]+| ?[a-zA-Z]+| +|./gs;
  let match;
  while ((match = parts.exec(text))) {
    const part = match[0], code = part.charCodeAt(0);
    if (code >= 48 && code <= 57) n += Math.ceil(part.length / 3);
    else if (code >= 65 || (code === 32 && part.charCodeAt(1) >= 65)) n += Math.ceil(part.length / 6);
    else n++;
  }
  return n;
}

// Keep shared prefixes and suffixes in the definition. Each slot must retain
// at least one character. Never embed a literal marker or split a surrogate.
function bounds(rows, k) {
  const first = rows[0].fields[k];
  if (first.includes('~')) return [0, 0];
  let min = first.length, left = min - 1, right = left;
  for (const { fields } of rows) {
    const s = fields[k];
    min = Math.min(min, s.length);
    let i = 0;
    while (i < left && i < min - 1 && s[i] === first[i]) i++;
    left = i;
    i = 0;
    while (i < right && i < min - 1 && s[s.length - i - 1] === first[first.length - i - 1]) i++;
    right = i;
  }
  if (/[\uD800-\uDBFF]/.test(first.charAt(left - 1))) left--;
  right = Math.min(right, min - left - 1);
  if (/[\uDC00-\uDFFF]/.test(first.charAt(first.length - right))) right--;
  return [left, right];
}

function plan(rows) {
  const first = rows[0], slots = [];
  let k = 0;
  const template = first.raw.replace(TOKEN, value => {
    const i = k++;
    if (!value.includes('~') && rows.every(r => r.fields[i] === value)) return value;
    const [left, right] = bounds(rows, i);
    slots.push({ i, left, right });
    return value.slice(0, left) + '~' + value.slice(value.length - right);
  });
  let score = cost(template) + 4 + rows.length * 2;
  const values = rows.map(({ fields }) => slots.map(({ i, left, right }) => {
    const s = fields[i], v = s.slice(left, s.length - right);
    score += cost(' ' + v);
    return v;
  }));
  return { score, groups: [{ rows, template, values }] };
}

function add(map, key, row) {
  if (!map.has(key)) map.set(key, []);
  map.get(key).push(row);
}

// Compare one broad template against narrower ones. Split on recurring
// values (levels, services, etc.) only when the extra definitions pay off.
function discover(rows, depth = 0) {
  const raw = { score: rows.reduce((n, r) => n + r.cost, 0), groups: [] };
  if (rows.length < 2) return raw;
  let best = plan(rows);
  if (raw.score <= best.score) best = raw;
  if (depth >= 6 || rows.length < 4) return best;
  let split, gain = 0;
  for (let i = 0; i < rows[0].fields.length; i++) {
    const parts = new Map();
    for (const row of rows) {
      add(parts, row.fields[i], row);
      if (parts.size > 32) break;
    }
    if (parts.size < 2 || parts.size > 32) continue;
    let saving = 0;
    for (const [value, bucket] of parts) saving += (bucket.length - 1) * cost(' ' + value) - 5;
    if (saving > gain) { gain = saving; split = parts; }
  }
  if (split) {
    const children = [...split.values()].map(part => discover(part, depth + 1));
    const score = children.reduce((n, p) => n + p.score, 0);
    if (score < best.score) return { score, groups: children.flatMap(p => p.groups) };
  }
  return best;
}

export function encode(text) {
  const shapes = new Map();
  let rawScore = 0;
  const lines = text.split('\n').map(raw => {
    const fields = [];
    const shape = raw.replace(TOKEN, value => { fields.push(value); return '~'; });
    const lineCost = cost(raw) + 1;
    rawScore += lineCost;
    const row = { raw, fields, cost: lineCost + 1 };
    add(shapes, shape, row);
    return row;
  });
  let score = cost(HEADER) + 1;
  for (const rows of shapes.values()) {
    const result = discover(rows);
    score += result.score;
    for (const group of result.groups) {
      group.rows.forEach((row, i) => { row.group = group; row.values = group.values[i]; });
    }
  }
  const out = [HEADER];
  let nextId = 1;
  for (const { raw, group, values } of lines) {
    if (!group) { out.push('!' + raw); continue; }
    if (!group.id) {
      group.id = nextId++;
      out.push(`=${group.id} ${group.template}`);
    }
    out.push([group.id, ...values].join(' '));
  }
  const encoded = out.join('\n');
  return text.startsWith(MAGIC) || (encoded.length < text.length && score < rawScore) ? encoded : text;
}

export function decode(encoded) {
  if (!encoded.startsWith(MAGIC)) return encoded;
  const [header, ...rows] = encoded.split('\n');
  if (header !== HEADER) throw new Error('not pintilogger/2 output');
  const templates = new Map(), out = [];
  for (const row of rows) {
    if (row[0] === '!') { out.push(row.slice(1)); continue; }
    if (row[0] === '=') {
      const space = row.indexOf(' ');
      templates.set(row.slice(1, space), row.slice(space + 1));
      continue;
    }
    const [id, ...values] = row.split(' ');
    let i = 0;
    out.push(templates.get(id).replace(/~/g, () => values[i++]));
  }
  return out.join('\n');
}

