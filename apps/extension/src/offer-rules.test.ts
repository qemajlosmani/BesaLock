import { emptyContent, type EntryView } from '@besalock/client';
import { expect, test } from 'vitest';
import {
  attemptIn,
  choosePassword,
  isOfferRequest,
  judge,
  mayOpen,
  stillCounts,
  type Asked,
  type SecretField,
} from './offer-rules.ts';

const ORIGIN = 'https://shop.example';
const entry = (id: string, username: string, password: string, more = {}): EntryView => ({
  id,
  vaultId: 'v',
  version: 1,
  editable: true,
  favourite: false,
  groupId: null,
  leaks: null,
  content: {
    ...emptyContent('login', 1),
    urls: [ORIGIN],
    fields: [
      { id: 'username', kind: 'text', value: username, changedAt: 1 },
      { id: 'password', kind: 'secret', value: password, changedAt: 1 },
    ],
  },
  ...more,
});

test('saved, changed or new: only logins of exactly this host count', () => {
  const entries = [entry('a', 'Anna', 'pw-1'), entry('b', 'ben', 'pw-2')];
  const kind = (username: string, password: string, origin = ORIGIN) =>
    judge({ username, password }, origin, entries);
  expect(kind('anna ', 'pw-1')).toEqual({ kind: 'saved' });
  expect(kind('anna', 'other')).toEqual({ kind: 'update', entryId: 'a' });
  expect(kind('carla', 'pw-1')).toEqual({ kind: 'new' });
  for (const other of [
    'https://www.shop.example',
    'https://shop.example:8443',
    'http://shop.example',
  ])
    expect(kind('anna', 'pw-1', other), other).toEqual({ kind: 'new' });
  // Without a name: known password, or a guess only when there is nothing to choose.
  expect(kind('', 'pw-2')).toEqual({ kind: 'saved' });
  expect(kind('', 'other')).toEqual({ kind: 'new' });
  expect(judge({ username: '', password: 'x' }, ORIGIN, entries.slice(0, 1))).toEqual({
    kind: 'update',
    entryId: 'a',
  });
  const locked = [entry('a', 'anna', 'pw-1', { editable: false })];
  expect(judge({ username: 'anna', password: 'x' }, ORIGIN, locked)).toEqual({ kind: 'new' });
});

test.each<[string, [string, SecretField['kind']][], string | undefined]>([
  ['a login', [['a', 'plain']], 'a'],
  [
    'sign up with a repeat',
    [
      ['a', 'plain'],
      ['a', 'repeat'],
    ],
    'a',
  ],
  [
    'sign up, the repeat differs',
    [
      ['a', 'plain'],
      ['b', 'repeat'],
    ],
    undefined,
  ],
  [
    'all marked as new',
    [
      ['a', 'new'],
      ['a', 'new'],
    ],
    'a',
  ],
  [
    'new ones that differ',
    [
      ['a', 'new'],
      ['b', 'new'],
    ],
    undefined,
  ],
  [
    'a change with old, new and repeat',
    [
      ['o', 'plain'],
      ['n', 'new'],
      ['n', 'repeat'],
    ],
    'n',
  ],
  [
    'a change without any marks',
    [
      ['o', 'plain'],
      ['n', 'plain'],
      ['n', 'plain'],
    ],
    'n',
  ],
  [
    'two unmarked that differ',
    [
      ['o', 'plain'],
      ['n', 'plain'],
    ],
    undefined,
  ],
  ['nothing', [], undefined],
])('which password counts: %s', (_name, fields, expected) => {
  expect(choosePassword(fields.map(([value, kind]) => ({ value, kind })))).toBe(expected);
});

test('A39: the question opens rarely by itself', () => {
  const now = 100 * 60_000;
  const opened = (host: string, how: Asked['how'] = 'opened', ago = 0): Asked => ({
    host,
    at: now - ago,
    how,
  });
  expect(mayOpen([], 'a', false, now)).toBe(true);
  const five = ['a', 'b', 'c', 'd', 'e'].map((host) => opened(host));
  expect(mayOpen(five.slice(1), 'f', false, now)).toBe(true);
  expect(mayOpen(five, 'f', false, now)).toBe(false);
  expect(mayOpen(five, 'f', false, now + 11 * 60_000)).toBe(true);
  expect(mayOpen([opened('a', 'later')], 'a', false, now)).toBe(false);
  expect(mayOpen([opened('a', 'later')], 'b', false, now)).toBe(true);
  const locked = opened('a', 'locked', 60 * 60_000);
  expect(mayOpen([locked], 'a', true, now)).toBe(false);
  expect(mayOpen([locked], 'a', false, now)).toBe(true);
  expect(stillCounts(locked, now)).toBe(true);
  expect(stillCounts(opened('a', 'opened', 60 * 60_000), now)).toBe(false);
});

test('only known messages are taken', () => {
  expect(attemptIn({ attempt: { username: 'a', password: 'b' } })).toEqual({
    username: 'a',
    password: 'b',
  });
  for (const bad of [
    null,
    'state',
    { attempt: null },
    { attempt: { username: 'a' } },
    { attempt: { username: '', password: '' } },
    { attempt: { username: 'a', password: 'x'.repeat(1001) } },
  ])
    expect(attemptIn(bad)).toBeNull();
  const save = {
    id: 'i',
    entryId: null,
    title: 't',
    url: 'u',
    username: 'n',
    vaultId: 'v',
    groupId: null,
  };
  expect(isOfferRequest({ page: 'save', save })).toBe(true);
  expect(isOfferRequest({ page: 'save', save: { ...save, entryId: 1 } })).toBe(false);
  expect(isOfferRequest({ page: 'save', save: { ...save, vaultId: undefined } })).toBe(false);
  expect(isOfferRequest({ page: 'offer', later: 'i' })).toBe(true);
  expect(isOfferRequest({ page: 'offer', later: 1 })).toBe(false);
  expect(isOfferRequest({ page: 'host' })).toBe(false);
});
