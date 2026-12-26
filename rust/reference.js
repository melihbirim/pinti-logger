// The original JavaScript encoder. Not published: the tests compare the Rust encoder with it.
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
// This runs for every candidate, so it scans characters: a regular expression is much slower.
const isDigit = c => c >= 48 && c <= 57;
const isLetter = c => (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
const isWord = c => isDigit(c) || isLetter(c);
function cost(text) {
  let n = 0;
  for (let i = 0; i < text.length;) {
    const start = i, c = text.charCodeAt(i++);
    if (isDigit(c)) {
      while (isDigit(text.charCodeAt(i))) i++;
      n += Math.ceil((i - start) / 3);
    } else if (isLetter(c) || (c === 32 && isLetter(text.charCodeAt(i)))) {
      while (isLetter(text.charCodeAt(i))) i++;
      n += Math.ceil((i - start) / 6);
    } else {
      if (c === 32) while (text.charCodeAt(i) === 32) i++;
      n++;
    }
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
  // Do not cut through a word or number unless a good part of it stays visible. In "from 1~"
  // readers overlook the 1 and report a wrong address, while a long timestamp is safe to cut.
  const head = /[a-z\d]*$/i.exec(first.slice(0, left))[0].length;
  if (head < 6 && rows.some(r => isWord(r.fields[k].charCodeAt(left)))) left -= head;
  const tail = /^[a-z\d]*/i.exec(first.slice(first.length - right))[0].length;
  if (right && tail < 6 && rows.some(r => isWord(r.fields[k].charCodeAt(r.fields[k].length - right - 1)))) right -= tail;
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

// A value that changes only now and then, such as a date or a container ID, is
// dearer on every line than in a template that is written again at each change.
// So also try one definition per run of lines in which such values stay the same.
function planRuns(rows) {
  const whole = plan(rows);
  const definition = 2 * rows[0].raw.length; // values changing at different times each redefine
  const steady = rows[0].fields.map((_, i) => i).filter(i => {
    let changes = 0, size = 0;
    for (let r = 0; r < rows.length; r++) {
      const value = rows[r].fields[i];
      size += value.length + 1;
      if (r && value !== rows[r - 1].fields[i]) changes++;
    }
    return changes && changes * definition < size;
  });
  if (!steady.length) return whole;
  const runs = [];
  rows.forEach((row, r) => {
    if (r && steady.every(i => row.fields[i] === rows[r - 1].fields[i])) runs.at(-1).push(row);
    else runs.push([row]);
  });
  const family = {}; // the runs share one template number
  let score = 0;
  const groups = runs.flatMap(run => {
    const planned = plan(run), raw = run.reduce((n, row) => n + row.cost, 0);
    score += Math.min(planned.score, raw);
    return planned.score < raw ? planned.groups.map(group => ({ ...group, family })) : [];
  });
  return score < whole.score ? { score, groups } : whole;
}

function add(map, key, row) {
  const bucket = map.get(key);
  if (bucket) bucket.push(row);
  else map.set(key, [row]);
}

// Compare one broad template against narrower ones. Split on recurring
// values (levels, services, etc.) only when the extra definitions pay off.
function discover(rows, depth = 0) {
  const raw = { score: rows.reduce((n, r) => n + r.cost, 0), groups: [] };
  if (rows.length < 2) return raw;
  let best = planRuns(rows);
  if (raw.score <= best.score) best = raw;
  if (depth >= 6 || rows.length < 4) return best;
  let split, gain = 0;
  for (let i = 0; i < rows[0].fields.length; i++) {
    const parts = new Map();
    for (const row of rows) add(parts, row.fields[i], row);
    if (parts.size < 2) continue;
    // Values that repeat enough to pay for a definition get their own part, the rest stay
    // together. Stack traces need this: many different frames, most of them repeated.
    const own = [], rest = new Set();
    let saving = 0;
    for (const [value, bucket] of parts) {
      const saved = bucket.length > 1 ? (bucket.length - 1) * cost(' ' + value) - 5 : 0;
      if (saved > 0) { saving += saved; own.push(bucket); } else rest.add(value);
    }
    if (saving > gain) {
      gain = saving;
      split = rest.size ? [...own, rows.filter(row => rest.has(row.fields[i]))] : own;
    }
  }
  if (split) {
    const children = split.map(part => discover(part, depth + 1));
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
    if (!group) { out.push(raw && '!' + raw); continue; } // a lone "!" at the end looks like a cut-off log
    if (!group.id) {
      const family = group.family ?? group;
      group.id = family.id ??= nextId++;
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
    if (!row || row[0] === '!') { out.push(row.slice(1)); continue; } // older files write a blank line as "!"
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
