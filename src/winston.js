import { Writable } from 'node:stream';
import { finished } from 'node:stream/promises';
import { buffer } from './recorder.js';

// Where Winston keeps the plain level name and the formatted line.
const LEVEL = Symbol.for('level'), MESSAGE = Symbol.for('message');

export function recorder({ level = 'error', ...options }) {
  const { add, end } = buffer(options);
  let logger, ending;
  const stream = new Writable({
    objectMode: true,
    write(info, _, done) {
      const rank = logger.levels[info[LEVEL]];
      // Winston leaves it to each transport to respect the logger's level. Lower is more severe.
      if (rank <= logger.levels[logger.level]) add(info[MESSAGE] + '\n', rank <= logger.levels[level]);
      done();
    },
  });
  stream.log = () => {}; // Winston only accepts transports that have a log method
  stream.once('pipe', source => {
    if (!(level in source.levels)) throw new RangeError(`the logger has no level "${level}"`);
    logger = source;
  });
  const close = stream.end.bind(stream);
  stream.end = () => ending ??= (async () => {
    await new Promise(setImmediate); // a new logger passes on its first lines a moment later
    await end();
    logger?.unpipe(stream); // logging after the end must not break the app
    close();
    await finished(stream);
  })();
  return stream;
}
