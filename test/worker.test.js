import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { decode } from '../src/encode.js';

const MAX_BYTES = 1_000_000;
const env = { ACCESS_KEY: 'test-only' };
const call = (body, { method = 'POST', path = '/encode', auth = 'Bearer test-only', e = env } = {}) =>
  worker.fetch(new Request('http://localhost' + path, { method, body, headers: auth ? { authorization: auth } : {} }), e);

test('encodes a body', async () => {
  const raw = 'GET /a 200\nGET /a 404\n';
  const res = await call(raw);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-raw-bytes'), String(raw.length));
  assert.equal(decode(await res.text()), raw);
});

test('rejects bad requests', async () => {
  assert.equal((await call('x', { auth: null })).status, 401);
  assert.equal((await call('x', { auth: 'Bearer wrong' })).status, 401);
  assert.equal((await call('x', { auth: 'Bearer undefined', e: {} })).status, 401);
  assert.equal((await call(undefined, { method: 'GET' })).status, 405);
  assert.equal((await call('x', { path: '/' })).status, 404);
  assert.equal((await call('')).status, 400);
  assert.equal((await call(new Uint8Array([0xff, 0xfe]))).status, 400);
  assert.equal((await call('a'.repeat(MAX_BYTES))).status, 200);
  assert.equal((await call('a'.repeat(MAX_BYTES + 1))).status, 413);
});
