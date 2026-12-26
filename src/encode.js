import { load } from '#core';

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

const MAX_MEMORY = 64 * 1024 * 1024;
let module, core; // loaded at the first call, so an app that never packs anything never pays for it

// The encoder is written in Rust, see rust/src/encode.rs. Text crosses as UTF-16 units, which keeps
// even broken surrogates intact.
export function encode(text) {
  module ??= load();
  core ??= new WebAssembly.Instance(module).exports;
  const { memory, input, encode, output } = core;
  try {
    const start = input(text.length);
    const units = new Uint16Array(memory.buffer, start, text.length);
    for (let i = 0; i < units.length; i++) units[i] = text.charCodeAt(i);
    const length = encode();
    if (!length) return text;
    const packed = new Uint16Array(memory.buffer, output(), length);
    let result = '';
    for (let i = 0; i < length; i += 8192) result += String.fromCharCode.apply(null, packed.subarray(i, i + 8192));
    return result;
  } catch (error) {
    core = undefined; // a failed call can leave broken memory behind
    throw error;
  } finally {
    // WebAssembly memory never shrinks, so start again after a very large text.
    if (memory.buffer.byteLength > MAX_MEMORY) core = undefined;
  }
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
