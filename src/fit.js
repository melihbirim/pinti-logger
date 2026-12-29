import { encode } from './encode.js';

const ERROR = /(error|exception)\b|(\b|\dm)(fail|failed|failure|fatal|panic(ked)?|traceback|assert\w*)\b|exit code [1-9]|"level":[56]0/i; // \dm ends a color code, 50 and 60 are Pino's error levels
const TAIL = 10, AROUND = 3; // chosen on public CI logs, see bench/README.md

// About how many tokens a model counts, set 10% high because tokenizers differ.
export function estimateTokens(text) {
  let count = 0;
  for (const _ of text.matchAll(/\d{1,3}|[^\x00-\x7f]|\x1b| ?[a-z]{1,6}| ?[!-/:-@[-`{-~]{1,2}|\s+|[^]/gi)) count++;
  return Math.ceil(count * 1.1);
}

// Packs a log into about maxTokens. A log that fits is packed whole. From a longer one it keeps the
// end and the lines around errors, and notes every gap in the text, so nothing goes missing silently.
export function fit(text, maxTokens) {
  if (!(maxTokens > 0)) throw new RangeError('maxTokens must be a positive number');
  const whole = encode(text);
  if (estimateTokens(whole) <= maxTokens) return whole;

  const lines = text.split('\n'), errors = lines.map(line => ERROR.test(line));
  const order = rank(lines, errors, maxTokens);
  let best, low = 0, high = 1;
  const fits = count => {
    const packed = encode(excerpt(lines, errors, order.slice(0, count)));
    if (estimateTokens(packed) > maxTokens) return false;
    best = packed;
    return true;
  };
  while (high <= order.length && fits(high)) { low = high; high *= 2; }
  high = Math.min(high, order.length + 1);
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (fits(middle)) low = middle; else high = middle;
  }
  if (best === undefined) throw new RangeError(`${maxTokens} tokens is too small for this log`);
  return best;
}

// Line numbers, most useful first: the end, then errors with the lines around them, then the rest.
// Later errors come first, and an error seen before only counts once all different ones are in.
function rank(lines, errors, maxTokens) {
  const order = [], seen = new Set(), shapes = new Set(), fresh = [], repeated = [];
  const add = i => {
    if (i < 0 || i >= lines.length || seen.has(i)) return;
    seen.add(i);
    // One huge line must not use up the budget.
    if (lines[i].length <= maxTokens / 2 || estimateTokens(lines[i]) <= maxTokens / 4) order.push(i);
  };
  for (let i = lines.length - 1; i >= lines.length - TAIL; i--) add(i);
  errors.forEach((isError, i) => {
    if (!isError) return;
    const shape = lines[i].replace(/[\da-f]{8,}|\d+/gi, '0');
    (shapes.has(shape) ? repeated : fresh).push(i);
    shapes.add(shape);
  });
  for (const i of [...fresh.reverse(), ...repeated.reverse()]) {
    add(i);
    for (let k = 1; k <= AROUND; k++) { add(i + k); add(i - k); }
  }
  for (let i = lines.length - 1; i >= 0; i--) add(i);
  return order;
}

function excerpt(lines, errors, kept) {
  const out = [];
  let next = 0, missed = 0;
  const skipTo = end => {
    if (end > next) out.push(`[pinti: lines ${next + 1} to ${end} left out]`);
    for (; next < end; next++) if (errors[next]) missed++;
  };
  for (const i of kept.sort((a, b) => a - b)) {
    skipTo(i);
    out.push(lines[i]);
    next = i + 1;
  }
  skipTo(lines.length);
  return `[pinti: this log was too long, so only ${kept.length} of ${lines.length} lines are here. ` +
    `${missed} lines that look like errors are left out. Counts below cover only the lines kept.]\n` + out.join('\n');
}
