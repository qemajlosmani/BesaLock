import { randomBytes } from '@besalock/crypto';
import * as fc from 'fast-check';
import { expect, test } from 'vitest';
import * as codes from './codes.ts';
import { idFrom } from './records.ts';

const code: codes.SetupCode = {
  server: 'https://vault.example:8443',
  accountId: idFrom(new Uint8Array(16).fill(1)),
  secretKey: new Uint8Array(16).fill(2),
  pin: new Uint8Array(16).fill(3),
};

test('format 1 of the setup code is fixed', () => {
  expect(codes.encodeSetupCode(code)).toMatchInlineSnapshot(
    `"04D6G-X3ME1-SKMBS-FESGQ-AV3M5-SJQGR-BDE1P-6AEHR-6GT36-08104-0G208-1040G-20810-40G20-82081-040G2-08104-0G208-1040G-20C1G-60R30-C1G60-R30C1-G60R3-0D641-WVF"`,
  );
});

test('a setup code survives small letters, spaces and look-alike characters', () => {
  const text = codes.encodeSetupCode(code);
  const typed = ` ${text.toLowerCase().replaceAll('-', ' ').replaceAll('0', 'o').replaceAll('1', 'l')} `;
  expect(codes.decodeSetupCode(typed)).toEqual(code);
});

test('one wrong character is noticed', () => {
  const text = codes.encodeSetupCode(code).replaceAll('-', '');
  for (let at = 0; at < text.length; at++) {
    const wrong = text.slice(0, at) + (text[at] === 'A' ? 'B' : 'A') + text.slice(at + 1);
    expect(codes.decodeSetupCode(wrong)).toBeUndefined();
  }
});

test('recovery keys and invitations can be read again', async () => {
  await fc.assert(
    fc.property(fc.uint8Array({ minLength: 32, maxLength: 32 }), (key) => {
      expect(codes.decodeRecoveryKey(codes.encodeRecoveryKey(key))).toEqual(key);
    }),
  );
  const link: codes.InvitationLink = {
    server: 'https://vault.example',
    invitationId: idFrom(randomBytes(16)),
    secret: randomBytes(16),
    companyId: idFrom(randomBytes(16)),
    rootKeyHash: randomBytes(32),
  };
  const text = codes.encodeInvitation(link);
  expect(new URL(text).search + new URL(text).pathname).toBe('/');
  expect(codes.decodeInvitation(text)).toEqual(link);
  expect(codes.decodeInvitation(text.slice(0, -1))).toBeUndefined();
});

test.each([
  ['vault.example', 'https://vault.example'],
  ['https://vault.example/path?x', 'https://vault.example'],
  ['http://vault.example', undefined],
  ['http://localhost:8787', 'http://localhost:8787'],
  ['http://localhost.evil.example', undefined],
  ['javascript:alert(1)', undefined],
  ['', undefined],
])('server address %s', (address, origin) => {
  expect(codes.serverOrigin(address)).toBe(origin);
});
