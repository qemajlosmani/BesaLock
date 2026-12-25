import * as fc from 'fast-check';
import { expect, test } from 'vitest';
import { emptyContent } from './entry-content.ts';
import { DEFAULT_PASSWORD_OPTIONS, generatePassword } from './generator.ts';
import { checkPasswords } from './security-check.ts';
import { passphraseAccepted, strengthOf } from './strength.ts';

const random = (length: number) => crypto.getRandomValues(new Uint8Array(length));

test('generated passwords have the asked length and kinds', async () => {
  await fc.assert(
    fc.property(fc.integer({ min: 8, max: 128 }), fc.boolean(), fc.boolean(), (length, d, s) => {
      const p = generatePassword({ kind: 'characters', length, digits: d, symbols: s }, random);
      expect(p).toHaveLength(length);
      expect(/\d/.test(p)).toBe(d);
      expect(/[^a-z\d]/i.test(p)).toBe(s);
    }),
  );
});

test('default passwords are strong, readable ones too', () => {
  for (let i = 0; i < 200; i++) {
    expect(strengthOf(generatePassword(DEFAULT_PASSWORD_OPTIONS, random))).toBe('strong');
    const readable = { ...DEFAULT_PASSWORD_OPTIONS, kind: 'syllables', length: 5 } as const;
    expect(strengthOf(generatePassword(readable, random))).toBe('strong');
  }
});

test('biased bytes are thrown away', () => {
  // 255 is above the last full multiple of every alphabet used here, so it must be skipped.
  let call = 0;
  const biased = (length: number) => {
    call++;
    return call % 2 === 1 ? new Uint8Array(length).fill(255) : random(length);
  };
  expect(generatePassword({ ...DEFAULT_PASSWORD_OPTIONS, length: 12 }, biased)).toHaveLength(12);
});

test.each(['', 'password', 'Sommer2024!', 'qwertz123456', 'aaaaaaaaaaaaaaaa', 'abcdefghijkl'])(
  '"%s" is weak',
  (password) => {
    expect(strengthOf(password)).toBe('weak');
    expect(passphraseAccepted(password)).toBe(false);
  },
);

test('the check finds weak, reused and old passwords', () => {
  const now = 1_798_000_000_000;
  const entry = (id: string, value: string, changedAt = now) => ({
    id,
    content: {
      ...emptyContent('login', changedAt),
      fields: [{ id: 'password', kind: 'secret' as const, value, changedAt }],
    },
  });
  const good = generatePassword(DEFAULT_PASSWORD_OPTIONS, random);
  const report = checkPasswords(
    [entry('a', good), entry('b', good, 1), entry('c', 'hallo'), entry('d', '')],
    now,
  );
  expect(report).toEqual({ leaked: [], weak: ['c'], reused: [['a', 'b']], old: ['b'], checked: 3 });
});
