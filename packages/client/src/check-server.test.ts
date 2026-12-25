import { expect, test } from 'vitest';
import { checkServer } from './check-server.ts';

const answering = (body: unknown, status = 200): typeof fetch => {
  return () => Promise.resolve(Response.json(body, { status }));
};
const meta = { name: 'BesaLock', apiVersion: 3, oldestClientApiVersion: 3 };

test.each([
  ['a matching server', meta, 200, { ok: true }],
  ['a newer server that still accepts us', { ...meta, apiVersion: 9 }, 200, { ok: true }],
  [
    'a server that needs newer clients',
    { ...meta, apiVersion: 4, oldestClientApiVersion: 4 },
    200,
    { ok: false, reason: 'client_too_old' },
  ],
  ['an unknown field', { ...meta, extra: 1 }, 200, { ok: false, reason: 'invalid_answer' }],
  ['a server error', meta, 500, { ok: false, reason: 'unreachable' }],
])('%s', async (_name, body, status, expected) => {
  expect(await checkServer('https://vault.example', answering(body, status))).toEqual(expected);
});

test('a network failure is a result, not an exception', async () => {
  const failing: typeof fetch = () => Promise.reject(new TypeError('offline'));
  expect(await checkServer('https://vault.example', failing)).toEqual({
    ok: false,
    reason: 'unreachable',
  });
});
