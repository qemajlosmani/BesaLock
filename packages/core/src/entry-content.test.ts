import { expect, test } from 'vitest';
import { applyEdit, emptyContent, entryContent, hostOf, matchesSearch } from './entry-content.ts';

const login = () => {
  const content = emptyContent('login', 1);
  return {
    ...content,
    title: 'Hosting',
    fields: content.fields.map((f) =>
      f.id === 'password' ? { ...f, value: 'old-secret' } : { ...f, value: 'anna' },
    ),
  };
};

test('a new entry follows the format', () => {
  for (const type of ['login', 'note', 'card'] as const)
    expect(entryContent.safeParse(emptyContent(type, 1)).success).toBe(true);
});

test('content with unknown fields or doubled field names is refused', () => {
  expect(entryContent.safeParse({ ...login(), extra: 1 }).success).toBe(false);
  const { fields } = login();
  expect(entryContent.safeParse({ ...login(), fields: [...fields, ...fields] }).success).toBe(
    false,
  );
});

test('an edit keeps the replaced value and only stamps what changed', () => {
  const before = login();
  const edited = {
    ...before,
    fields: before.fields.map((f) => (f.id === 'password' ? { ...f, value: 'new' } : f)),
  };
  const saved = applyEdit(before, edited, 50);
  expect(saved.history).toEqual([{ fieldId: 'password', value: 'old-secret', replacedAt: 50 }]);
  expect(saved.fields.map((f) => f.changedAt)).toEqual([1, 50, 1]);
});

test('a removed field stays in the history', () => {
  const before = login();
  const saved = applyEdit(before, { ...before, fields: before.fields.slice(0, 1) }, 9);
  expect(saved.history.map((h) => h.fieldId)).toEqual(['password', 'totp']);
});

test('search never looks at secrets', () => {
  expect(matchesSearch(login(), 'host ANNA')).toBe(true);
  expect(matchesSearch(login(), 'old-secret')).toBe(false);
});

test.each([
  ['https://a.example/x', 'a.example'],
  ['a.example', 'a.example'],
  ['http://a.example:8080', 'a.example:8080'],
  ['javascript://a.example', undefined],
  ['not a url', undefined],
])('host of %s', (url, host) => {
  expect(hostOf(url)).toBe(host);
});
