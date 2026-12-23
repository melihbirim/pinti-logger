// Lossless template encoder for raw log text. Each output carries its own definitions.
// A variable is any token holding a digit. A token holding the slot marker "~" is also
// sent as a value, so a literal "~" never lands in a template and reads as a slot.
// Match whole tokens, then test: one combined regex backtracks quadratically on long tokens.
const TOKEN = /[^\s|=,;:()[\]{}"']+/g;
const isVariable = token => /[\d~]/.test(token);

const MAGIC = '#pintilogger/';
export const HEADER =
  MAGIC +
  '2 "=N text" defines template N, "~" marks a slot; a later "=N" replaces it from there on. ' +
  '"N v1 v2" is a log line: template N with its slots filled in order. ' +
  '"!text" is a log line as is. Lines are in original order.';

// Slots whose value rarely changes, such as the date, are written into the template instead of
// every line. When one changes, the template is defined again, so fold only where that costs less.
function foldedSlots(template, rows) {
  return rows[0].map((_, slot) => {
    let changes = 0, saved = 0;
    for (let i = 0; i < rows.length; i++) {
      const value = rows[i][slot];
      if (value.includes('~')) return false; // would read as a slot inside the template
      if (i && value !== rows[i - 1][slot]) changes++;
      saved += value.length + 1;
    }
    // ponytail: factor 2 because slots changing at different times each redefine; best of 1-4 on LogHub
    return 2 * changes * (template.length + 4) < saved;
  });
}

// Returns the text unchanged when encoding would not make it smaller.
export function encode(text) {
  const groups = new Map(); // template -> { rows, id, folded, current }
  const lines = text.split('\n').map(raw => {
    const values = [];
    const template = raw.replace(TOKEN, t => (isVariable(t) ? (values.push(t), '~') : t));
    let group = groups.get(template);
    if (!group) groups.set(template, (group = { template, rows: [] }));
    group.rows.push(values);
    return { raw, group, values };
  });

  let nextId = 1;
  const out = [HEADER];
  for (const { raw, group, values } of lines) {
    if (group.rows.length === 1) { out.push('!' + raw); continue; }
    if (!group.id) {
      group.id = nextId++;
      group.folded = foldedSlots(group.template, group.rows);
    }
    let i = 0;
    const definition = group.template.replace(/~/g, () => (group.folded[i] ? values[i++] : (i++, '~')));
    if (definition !== group.current) {
      group.current = definition;
      out.push(`=${group.id} ${definition}`);
    }
    out.push([group.id, ...values.filter((_, slot) => !group.folded[slot])].join(' '));
  }
  const encoded = out.join('\n');
  // Text that already starts like our header is always encoded, so decode cannot mistake it.
  return encoded.length < text.length || text.startsWith(MAGIC) ? encoded : text;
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
