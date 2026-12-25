import { expect, test } from 'vitest';
import { sameSite } from './same-site.ts';

test('addresses of one owner', () => {
  expect(sameSite('google.com', 'accounts.google.com')).toBe(true);
  expect(sameSite('www.shop.co.uk', 'login.shop.co.uk')).toBe(true);
  expect(sameSite('a.b.example.de', 'example.de')).toBe(true);
});
test('A36: look-alikes, shared hosts and local names are never the same site', () => {
  for (const [saved, page] of [
    ['google.com', 'google.com.evil.example'],
    ['google.com', 'google.com-login.com'],
    ['google.com', 'accounts-google.com'],
    ['google.com', 'google.co'],
    ['google.com', 'gооgle.com'], // two Cyrillic letters
    ['google.com', 'xn--ggle-55da.com'],
    ['shop.co.uk', 'evil.co.uk'],
    ['co.uk', 'evil.co.uk'],
    ['anna.github.io', 'evil.github.io'],
    ['github.io', 'evil.github.io'],
    ['anna.vercel.app', 'evil.vercel.app'],
    ['bucket.s3.amazonaws.com', 'evil.s3.amazonaws.com'],
    ['intranet', 'evil.intranet'],
    ['nas.internal', 'evil.internal'],
    ['localhost', 'localhost'],
    ['10.0.0.1', '10.0.0.1'],
    ['example.com', 'example.com:8443'],
    ['', ''],
  ] as const)
    expect(sameSite(saved, page), `${saved} and ${page}`).toBe(false);
});
