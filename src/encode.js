const TOKEN = /[^\s|=,;:()[\]{}"']+/g;
const MAGIC = '#pintilogger/';
export const HEADER =
  MAGIC +
  '3 "=N xC text" is template N, used by C lines below it, until "=N" comes again. ' +
  '"~" is a slot, "~2" repeats value 2 of the line. ' +
  '"N v1 v2" is a log line: template N with its slots filled in order. ' +
  '"!text" is a log line as is. Lines are in original order. ' +
  'To count an event, add up C of every template that shows it, plus its "!" lines; if a slot decides it, count the lines with that value.';
const HEADER_2 = // still decoded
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
  // A digit immediately following ~ is a format 3 backreference.
  if (/\d/.test(first.charAt(first.length - right))) right = 0;
  // Keep the final numeric component of structured identifiers intact.
  if (left && /_\d+$/.test(first)) left = Math.min(left, first.lastIndexOf('_') + 1);
  return [left, right];
}

// Align columns first so a later repeat can prevent joining its source
// with a neighbouring field. Positions refer to the final output cells.
function plan(rows) {
  const first = rows[0], twins = new Map();
  const columns = first.fields.map((value, i) => {
    if (!value.includes('~') && rows.every(r => r.fields[i] === value)) return null;
    const key = value + ' ' + rows.at(-1).fields[i];
    const source = twins.get(key);
    if (source && rows.every(r => r.fields[i] === r.fields[source.i])) {
      source.repeated = true;
      return { source };
    }
    const [left, right] = bounds(rows, i);
    const column = { i, left, right };
    twins.set(key, column);
    return column;
  });

  const slots = [];
  let template = '', end = 0, k = 0;
  for (const match of first.raw.matchAll(TOKEN)) {
    const value = match[0], gap = first.raw.slice(end, match.index);
    end = match.index + value.length;
    const column = columns[k++];
    if (!column) { template += gap + value; continue; }
    const { source } = column;
    const { left, right } = source ?? column;
    const previous = columns[k - 2];
    if (!source && !column.repeated && !left && previous && !previous.source &&
        !previous.repeated && !previous.right && gap === ':') {
      slots.at(-1).push(column);
      template += value.slice(value.length - right);
      continue;
    }
    if (!source) {
      slots.push([column]);
      column.position = slots.length;
    }
    template += gap + value.slice(0, left) + '~' + (source?.position ?? '') + value.slice(value.length - right);
  }
  template += first.raw.slice(end);
  let score = cost(template) + 6 + rows.length * 2;
  const values = rows.map(({ fields }) => slots.map(parts => {
    let v = '';
    for (const { i, left, right } of parts) {
      const s = fields[i];
      v += (v ? ':' : '') + s.slice(left, s.length - right);
    }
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
      out.push(`=${group.id} x${group.rows.length} ${group.template}`);
    }
    out.push([group.id, ...values].join(' '));
  }
  const encoded = out.join('\n');
  return text.startsWith(MAGIC) || (encoded.length < text.length && score < rawScore) ? encoded : text;
}

export function decode(encoded) {
  if (!encoded.startsWith(MAGIC)) return encoded;
  const [header, ...rows] = encoded.split('\n');
  if (header !== HEADER && header !== HEADER_2) throw new Error('unknown pintilogger format: it may come from a newer pinti-logger, so try updating');
  const templates = new Map(), out = [];
  for (const row of rows) {
    if (row[0] === '!') { out.push(row.slice(1)); continue; }
    if (row[0] === '=') {
      const space = row.indexOf(' '), text = row.slice(space + 1);
      templates.set(row.slice(1, space), header === HEADER ? text.slice(text.indexOf(' ') + 1) : text);
      continue;
    }
    const [id, ...values] = row.split(' ');
    let i = 0;
    // Format 3 reserves digits after a marker for repeated cells.
    const template = templates.get(id);
    if (template === undefined) throw new Error('unknown template ' + id);
    const fill = position => {
      const value = values[position ? Number(position) - 1 : i++];
      if (value === undefined) throw new Error('missing value for template ' + id);
      return value;
    };
    // Format 2 permits literal digits immediately after a slot.
    out.push(header === HEADER_2
      ? template.replace(/~/g, () => fill())
      : template.replace(/~(\d*)/g, (_, position) => fill(position)));
    if (i !== values.length) throw new Error('extra values for template ' + id);
  }
  return out.join('\n');
}
