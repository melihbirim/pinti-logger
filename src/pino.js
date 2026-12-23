import { encode } from './encode.js';

// A Pino destination that remembers recent lines. When an error is logged, it passes them to
// onError as one compact text, ending with the error, and starts again from empty.
export function recorder({ onError, lines: max = 1000, level = 50 }) {
  if (typeof onError !== 'function') throw new TypeError('recorder needs an onError function');
  let lines = [], busy = false;
  const failed = e => console.error('pinti-logger: onError failed:', e); // must never break the app
  return {
    [Symbol.for('pino.metadata')]: true, // asks Pino to set lastLevel before each write
    lastLevel: 0,
    write(line) {
      lines.push(line);
      if (lines.length > max) lines.shift();
      // While onError is running, errors are only remembered. Otherwise an onError that logs
      // its own error would call itself forever.
      if (this.lastLevel < level || busy) return;
      const text = encode(lines.join(''));
      lines = [];
      busy = true;
      let result;
      try { result = onError(text); } catch (e) { failed(e); }
      if (typeof result?.then === 'function') result.then(null, failed).then(() => { busy = false; });
      else busy = false; // at once, so a handler that writes a file also catches an error just before exit
    },
    end() {},
  };
}
