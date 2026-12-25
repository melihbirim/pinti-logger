import { buffer } from './recorder.js';

export function recorder({ level = 50, ...options }) {
  const { add, end } = buffer(options);
  return {
    [Symbol.for('pino.metadata')]: true,
    lastLevel: 0,
    write(line) { add(line, this.lastLevel >= level); },
    end,
  };
}
