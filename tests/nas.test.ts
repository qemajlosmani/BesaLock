import { createPrivateKey, X509Certificate } from 'node:crypto';
import { expect, test } from 'vitest';
import { makeRoot, nasAddress } from '../release/nas-root.ts';

test('the address of a NAS is one name with a dot, or an IPv4 address', () => {
  for (const [text, address] of [
    [' My-NAS.local ', 'my-nas.local'],
    ['nas.fritz.box', 'nas.fritz.box'],
    ['192.168.1.50', '192.168.1.50'],
    ['nas', null],
    ['192.168.1.500', null],
    ['https://nas.local', null],
    ['nas.local:8443', null],
    ['-nas.local', null],
    ['a b.local', null],
    ['nas.local\nother.example', null],
    ['', null],
  ] as const)
    expect(nasAddress(text), text).toBe(address);
});

test.each(['my-nas.local', '192.168.1.50'])('the root certificate for %s', (address) => {
  const now = Date.UTC(2026, 11, 25);
  const { certificate, key } = makeRoot(address, now);
  const root = new X509Certificate(certificate);
  expect(root.ca).toBe(true);
  expect(root.subject).toBe(`CN=BesaLock ${address}`);
  expect(root.checkIssued(root)).toBe(true);
  expect(root.verify(root.publicKey)).toBe(true);
  expect(root.checkPrivateKey(createPrivateKey(key))).toBe(true);
  expect(root.validFromDate.getTime()).toBeLessThan(now);
  expect(new Date(root.validTo).getUTCFullYear()).toBe(2036);
  expect(makeRoot(address, now).certificate).not.toBe(certificate);
  // Only this one address: the limit is inside, together with the refusal of all others.
  const limit =
    address === 'my-nas.local' ? '820c6d792d6e61732e6c6f63616c' : '8708c0a80132ffffffff';
  const rest = address === 'my-nas.local' ? '87080000000000000000' : '30028200';
  expect(root.raw.toString('hex')).toContain('0603551d1e');
  expect(root.raw.toString('hex')).toContain(limit);
  expect(root.raw.toString('hex')).toContain(rest);
});
