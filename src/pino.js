import { AsyncLocalStorage } from 'node:async_hooks';
import { encode } from './encode.js';

// Ignore recursive triggers only in the callback's own async context.
// Independent requests can still report errors while delivery is pending.
const delivering = new AsyncLocalStorage();

export function recorder({ onError, lines: max = 1000, level = 50, wait = 100 }) {
  if (typeof onError !== 'function') throw new TypeError('recorder needs an onError function');
  if (!Number.isSafeInteger(max) || max < 1) throw new RangeError('lines must be a positive integer');
  const pending = new Set();
  const id = Symbol();
  let lines = [], timer, after = 0;
  const failed = e => console.error('pinti-logger: onError failed:', e);

  function handOver() {
    if (!timer) return;
    clearTimeout(timer);
    process.off('exit', handOver);
    timer = undefined;
    const text = encode(lines.join(''));
    lines = [];
    try {
      const result = delivering.run(id, onError, text);
      if (typeof result?.then === 'function') {
        const task = Promise.resolve(result).catch(failed).finally(() => pending.delete(task));
        pending.add(task);
      }
    } catch (e) { failed(e); }
  }

  return {
    [Symbol.for('pino.metadata')]: true,
    lastLevel: 0,
    write(line) {
      lines.push(line);
      if (lines.length > max) lines.shift();
      if (timer) {
        if (++after >= max / 2) handOver();
      } else if (this.lastLevel >= level && delivering.getStore() !== id) {
        after = 0;
        timer = setTimeout(handOver, wait);
        process.on('exit', handOver);
        if (max === 1) handOver();
      }
    },
    async end() {
      handOver();
      await Promise.all(pending);
    },
  };
}
