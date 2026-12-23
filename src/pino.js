import { encode } from './encode.js';

// A Pino destination that remembers recent lines. Shortly after an error is logged, it passes
// them to onError as one compact text and starts again from empty. It waits a moment because
// apps often log which request failed just after the error itself.
export function recorder({ onError, lines: max = 1000, level = 50, wait = 100 }) {
  if (typeof onError !== 'function') throw new TypeError('recorder needs an onError function');
  let lines = [], timer, after = 0, busy = false;
  const failed = e => console.error('pinti-logger: onError failed:', e); // must never break the app
  function handOver() {
    clearTimeout(timer);
    process.off('exit', handOver);
    timer = undefined;
    const text = encode(lines.join(''));
    lines = [];
    busy = true;
    let result;
    try { result = onError(text); } catch (e) { failed(e); }
    if (typeof result?.then === 'function') result.then(null, failed).then(() => { busy = false; });
    else busy = false;
  }
  return {
    [Symbol.for('pino.metadata')]: true, // asks Pino to set lastLevel before each write
    lastLevel: 0,
    write(line) {
      lines.push(line);
      if (lines.length > max) lines.shift();
      if (timer) {
        if (++after >= max / 2) handOver(); // busy app: keep room for the lines before the error
      } else if (this.lastLevel >= level && !busy) {
        // While onError is running, errors are only remembered. Otherwise an onError that logs
        // its own error would call itself forever.
        after = 0;
        timer = setTimeout(handOver, wait);
        process.on('exit', handOver);
      }
    },
    end() {},
  };
}
