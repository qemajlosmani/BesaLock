import { expect, test } from 'vitest';
import { parseTotpKey, totpCode, type TotpKey } from './totp.ts';

// RFC 6238, appendix B
const seed = (length: number) => new TextEncoder().encode('1234567890'.repeat(7).slice(0, length));
test.each([
  ['SHA1', 20, 59, '94287082'],
  ['SHA256', 32, 59, '46119246'],
  ['SHA512', 64, 59, '90693936'],
  ['SHA1', 20, 1111111109, '07081804'],
  ['SHA256', 32, 20000000000, '77737706'],
  ['SHA512', 64, 20000000000, '47863826'],
] as const)('%s with %i bytes at %i', (algorithm, length, seconds, code) => {
  const key: TotpKey = { secret: seed(length), algorithm, digits: 8, period: 30 };
  expect(totpCode(key, seconds * 1000)).toBe(code);
});

test('reads plain keys and otpauth addresses', () => {
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  expect(parseTotpKey(secret.toLowerCase())?.secret).toEqual(seed(20));
  const key = parseTotpKey(
    `otpauth://totp/Example:anna?secret=${secret}&algorithm=SHA256&digits=8&period=60`,
  );
  expect(key).toEqual({ secret: seed(20), algorithm: 'SHA256', digits: 8, period: 60 });
});

test.each([
  '',
  'not base32!',
  'otpauth://hotp/x?secret=GEZDGNBV',
  'otpauth://totp/x',
  'otpauth://totp/x?secret=GEZDGNBV&digits=99',
  'otpauth://totp/x?secret=GEZDGNBV&algorithm=MD5',
])('refuses %s', (text) => {
  expect(parseTotpKey(text)).toBeUndefined();
});
