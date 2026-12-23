// Lossless template encoder for raw log text. Each output carries its own definitions.
// Words with a digit are values and always get a slot. Other words get one only where merging
// two similar templates saves space. A word with the slot marker "~" is a value too, so a
// literal "~" never lands in a template and reads as a slot.
// Match whole words, then test: one combined regex backtracks quadratically on long words.
const SPLITS = [/[^\s|=,;:()[\]{}"']+/g, /[^\s|=,;:()[\]{}"'/]+/g]; // some logs shrink more when paths are split
const isVariable = word => /[\d~]/.test(word);
const isEpoch = value => /^\d{10,}$/.test(value);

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

// Splits every line into words and returns one row per line. Rows with the same template share
// a group: { shape, words, count, rows }, where a null word is a slot.
function groupLines(text, split) {
  const templates = new Map();
  const lines = text.split('\n').map(raw => {
    const variables = [];
    const key = raw.replace(split, word => (isVariable(word) ? (variables.push(word), '~') : word));
    let template = templates.get(key);
    if (!template) {
      const words = (raw.match(split) ?? []).map(word => (isVariable(word) ? null : word));
      templates.set(key, (template = { key, words, count: 0, shape: raw.replace(split, '~') }));
    }
    template.count++;
    return { raw, variables, template };
  });

  const sameShape = new Map(); // shape -> groups
  for (const template of templates.values()) {
    const groups = sameShape.get(template.shape) ?? [];
    sameShape.set(template.shape, groups);
    let best, bestGain = 0;
    // ponytail: only the 24 newest groups are tried, so odd input stays fast
    for (const group of groups.slice(-24)) {
      const gain = mergeGain(template, group);
      if (gain > bestGain) [best, bestGain] = [group, gain];
    }
    if (best) {
      best.words = best.words.map((word, i) => (word === template.words[i] ? word : null));
      best.count += template.count;
    } else groups.push((best = { ...template, rows: [] }));
    template.group = best;
  }

  return lines.map(({ raw, variables, template: { group, words } }) => {
    let v = 0;
    const values = [];
    words.forEach((word, i) => { if (group.words[i] === null) values.push(word ?? variables[v++]); });
    const row = { raw, group, values };
    group.rows.push(row);
    return row;
  });
}

// Characters saved by dropping the template and giving each differing word a slot.
function mergeGain(template, group) {
  let gain = template.key.length + 6, different = 0;
  template.words.forEach((word, i) => {
    const other = group.words[i];
    if (word === other) return;
    different++;
    if (word !== null) gain -= template.count * (word.length + 1);
    if (other !== null) gain -= group.count * (other.length + 1);
  });
  return different > template.words.length / 3 ? 0 : gain; // merged further, a template no longer says what happened
}

// Decides how each slot is written, then gives every row its definition and its cells.
function layOut({ shape, words, rows }) {
  // Changing a definition costs about this much. Factor 2: slots changing at different times each redefine.
  const redefine = 2 * (words.reduce((sum, word) => sum + (word?.length ?? 1), shape.length) + 4);
  const slots = [], twins = new Map();
  rows[0].values.forEach((first, s) => {
    const slot = { kept: 0 }; // how many characters are kept in the template
    slots.push(slot);
    const column = rows.map(row => row.values[s]);
    const length = column.reduce((least, value) => Math.min(least, value.length), Infinity);
    const shared = new Array(length + 1).fill(0); // how often neighbours share exactly this many leading characters
    let changes = 0, total = first.length + 1, literal = first.includes('~');
    for (let r = 1; r < column.length; r++) {
      const value = column[r], previous = column[r - 1];
      total += value.length + 1;
      if (value === previous) continue;
      changes++;
      literal ||= value.includes('~');
      let n = 0;
      while (n < length && value[n] === previous[n]) n++;
      shared[n]++;
    }
    // A value that rarely changes, such as the date, goes into the template.
    if (!literal && changes * redefine < total) { slot.kept = Infinity; return; }
    const ends = `${first} ${column.at(-1)}`, twin = twins.get(ends); // comparing with every slot is slow on wide lines
    if (twin !== undefined && rows.every(row => row.values[twin] === row.values[s])) {
      slot.repeats = slots[twin];
      slots[twin].repeated = true;
      slot.kept = slots[twin].kept;
      return;
    }
    twins.set(ends, s);
    slot.cell = true;
    if (literal) return;
    // So does the start of a value, up to a natural break. A timestamp may be cut anywhere.
    const timestamps = column.every(value => value.length === first.length && isEpoch(value));
    let best = 0, redefined = 0;
    for (let n = 1; n < length; n++) {
      redefined += shared[n - 1];
      const gain = n * rows.length - redefined * redefine;
      if (gain > best && (timestamps || column.every(value => /[^A-Za-z0-9]/.test(value[n - 1])))) [slot.kept, best] = [n, gain];
    }
  });

  // Neighbours such as 10:42:07 stay together as one value, which is easier to read than three.
  const gaps = shape.split('~');
  let next = 0;
  const slotAt = words.map(word => (word === null ? slots[next++] : undefined));
  const canJoin = slot => slot?.cell && !slot.repeated;
  let position = 0;
  words.forEach((_, w) => {
    const slot = slotAt[w];
    if (!slot?.cell) return;
    if (canJoin(slot) && !slot.kept && canJoin(slotAt[w - 1]) && /^\S$/.test(gaps[w])) slot.joined = gaps[w];
    else slot.position = ++position;
  });

  let texts, definition;
  for (const row of rows) {
    // Building a definition is slow, so reuse the last one while the text kept in it stays the same.
    if (!texts || slots.some(({ kept }, s) => kept && row.values[s].slice(0, kept) !== texts[s])) {
      texts = slots.map(({ kept }, s) => row.values[s].slice(0, kept));
      let s = 0;
      definition = gaps[0];
      words.forEach((word, w) => {
        if (word !== null) { definition += word + gaps[w + 1]; return; }
        const { kept, repeats, joined } = slots[s], text = texts[s++];
        if (joined) definition = definition.slice(0, -1); // the separator before it is in the value
        else definition += text + (kept === Infinity ? '' : '~' + (repeats?.position ?? ''));
        definition += gaps[w + 1];
      });
    }
    row.definition = definition;
    row.cells = '';
    slots.forEach(({ cell, joined, kept }, s) => {
      if (cell) row.cells += (joined ?? ' ') + (kept ? row.values[s].slice(kept) : row.values[s]);
    });
  }
  // A definition for a single line costs more than the line itself.
  let current;
  rows.forEach((row, r) => {
    if (row.definition !== current && row.definition !== rows[r + 1]?.definition) row.plain = true;
    else current = row.definition;
  });
}

function encodeWith(text, split) {
  let nextId = 1;
  const out = [HEADER];
  for (const row of groupLines(text, split)) {
    const { group } = row;
    if (group.rows.length > 1 && !group.laidOut) { layOut(group); group.laidOut = true; }
    if (group.rows.length === 1 || row.plain) { out.push('!' + row.raw); continue; }
    if (row.definition !== group.current) {
      group.id ??= nextId++;
      group.current = row.definition;
      group.use = { count: 0, at: out.length };
      out.push('');
    }
    // A repeat can be hundreds of lines below its template. The count tells a reader it is there.
    out[group.use.at] = `=${group.id} x${++group.use.count} ${row.definition}`;
    out.push(group.id + row.cells);
  }
  return out.join('\n');
}

// Returns the text unchanged when encoding would not make it smaller.
export function encode(text) {
  const [encoded] = (text.includes('/') ? SPLITS : [SPLITS[0]]).map(split => encodeWith(text, split)).sort((a, b) => a.length - b.length);
  // Text that already starts like our header is always encoded, so decode cannot mistake it.
  return encoded.length < text.length || text.startsWith(MAGIC) ? encoded : text;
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
    // A digit after "~" can only be a repeat: a slot always ends where a separator starts.
    out.push(templates.get(id).replace(/~(\d*)/g, (_, position) => values[position ? position - 1 : i++]));
  }
  return out.join('\n');
}
