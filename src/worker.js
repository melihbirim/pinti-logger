import { createHash, timingSafeEqual } from 'node:crypto';
import { encode } from './encode.js';

// ponytail: whole body held in memory, stream or chunk if 1 MB per call is too small
const MAX_BYTES = 1_000_000;

const sha256 = s => createHash('sha256').update(s).digest();
const reply = (status, body, headers) =>
  new Response(body, {
    status,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });

function authorized(request, key) {
  if (!key) return false; // no key configured: closed, not open
  return timingSafeEqual(sha256(request.headers.get('authorization') ?? ''), sha256(`Bearer ${key}`));
}

// Counts real bytes, since content-length can be missing. Returns null when over the limit.
async function readLimited(body) {
  const chunks = [];
  let size = 0;
  for await (const chunk of body ?? []) {
    size += chunk.byteLength;
    if (size > MAX_BYTES) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== '/encode') return reply(404, 'Not found\n');
    if (request.method !== 'POST') return reply(405, 'Use POST\n', { allow: 'POST' });
    if (!authorized(request, env.ACCESS_KEY)) return reply(401, 'Unauthorized\n', { 'www-authenticate': 'Bearer' });

    const bytes = await readLimited(request.body);
    if (!bytes) return reply(413, `Body over ${MAX_BYTES} bytes\n`);
    if (!bytes.length) return reply(400, 'Empty body\n');

    let text;
    try {
      text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
      return reply(400, 'Body is not valid UTF-8\n');
    }
    const encoded = encode(text);
    return reply(200, encoded, {
      'x-raw-bytes': String(bytes.length),
      'x-encoded-bytes': String(Buffer.byteLength(encoded)),
    });
  },
};
