import { emptyContent, type EntryView } from '@besalock/client';
import { expect, test } from 'vitest';
import {
  fillableHost,
  iconState,
  isFrameRequest,
  isPageRequest,
  loginFor,
  shownFirst,
} from './rules.ts';

const entry = (...urls: string[]): EntryView => ({
  id: 'e',
  vaultId: 'v',
  version: 1,
  editable: true,
  favourite: false,
  groupId: null,
  leaks: null,
  content: {
    ...emptyContent('login', 1),
    urls,
    fields: [{ id: 'password', kind: 'secret', value: 'pw', changedAt: 1 }],
  },
});

test('A24: only the exact host gets a login', () => {
  const saved = entry('https://shop.example/login');
  expect(loginFor(saved, 'https://shop.example')).toEqual({ username: '', password: 'pw' });
  for (const origin of [
    'https://www.shop.example',
    'https://example',
    'https://shop.example.evil.example',
    'https://shop.example:8443',
    'https://evilshop.example',
    'https://shop.example@evil.example',
    'https://ѕhop.example',
    'http://shop.example',
    'null',
    'file://',
    'chrome://settings',
  ])
    expect(loginFor(saved, origin), origin).toBeNull();
});
test('a port belongs to the host, and http works only on this computer', () => {
  expect(loginFor(entry('http://localhost:3000'), 'http://localhost:3000')).not.toBeNull();
  expect(loginFor(entry('http://localhost:3000'), 'http://localhost:3001')).toBeNull();
  expect(fillableHost('http://intranet.example')).toBeNull();
});
test('entries without an address, notes and unknown entries give nothing', () => {
  expect(loginFor(entry(''), 'https://shop.example')).toBeNull();
  expect(loginFor(undefined, 'https://shop.example')).toBeNull();
  const note = entry('https://shop.example');
  note.content.type = 'note';
  expect(loginFor(note, 'https://shop.example')).toBeNull();
});
test('only known requests are answered', () => {
  expect(isPageRequest({ page: 'fill', entryId: 'x' })).toBe(true);
  for (const bad of [
    null,
    'fill',
    {},
    { page: 'fill' },
    { page: 'all' },
    { page: 'fill', entryId: 1 },
  ])
    expect(isPageRequest(bad)).toBe(false);
});

test('A35: before a click a page learns one word, and only about its own host', () => {
  const open = { status: 'unlocked', entries: [entry('https://shop.example')] } as const;
  const state = (origin: string, off: string[] = []) =>
    iconState({ ...open, entries: [...open.entries] }, origin, off);
  expect(state('https://shop.example')).toBe('match');
  expect(state('https://shop.example', ['shop.example'])).toBe('off');
  for (const origin of [
    'https://login.shop.example',
    'https://shop.example.evil.example',
    'https://shop.example:8443',
    'http://shop.example',
    'null',
  ])
    expect(state(origin), origin).toBe('off');
  // Locked says nothing about what is saved.
  const locked = { status: 'locked', entries: [] } as const;
  expect(iconState({ ...locked, entries: [] }, 'https://any.example', [])).toBe('locked');
  expect(iconState({ ...locked, entries: [] }, 'http://any.example', [])).toBe('off');
  expect(iconState({ status: 'new', entries: [] }, 'https://any.example', [])).toBe('off');
});
test('only known requests of the frame and the switches are answered', () => {
  expect(isFrameRequest({ frame: 'use', token: 't', entryId: 'e' })).toBe(true);
  for (const bad of [null, 'state', { frame: 'use' }, { frame: 'all', token: 't' }])
    expect(isFrameRequest(bad)).toBe(false);
  expect(isFrameRequest({ frame: 'use', token: 't', entryId: 1 })).toBe(false);
  expect(isPageRequest({ page: 'icons', on: true })).toBe(true);
  expect(isPageRequest({ page: 'icons', on: 'yes' })).toBe(false);
});

test('the account a page shows comes first, and nothing is left out', () => {
  const logins = ['anna@work', 'anna@home', ''].map((username) => ({ username }));
  const order = (text: string) => shownFirst(logins, text).map((login) => login.username);
  expect(order('Hi! Anna@Home (change)')).toEqual(['anna@home', 'anna@work', '']);
  expect(order('hanna@homestead')).toEqual(['anna@work', 'anna@home', '']);
});
