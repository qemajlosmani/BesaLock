import { expect, test } from 'vitest';
import { WEB_POLICY } from './meta.ts';

// Every word counts. Whoever changes this test changes what a page may load or contact.
test('the policy of the web app is exactly this', () => {
  expect(WEB_POLICY.split('; ')).toEqual([
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self'",
    "font-src 'self'",
    "connect-src 'self' https://api.pwnedpasswords.com",
    "worker-src 'self'",
    "manifest-src 'self'",
    "base-uri 'self'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ]);
});
