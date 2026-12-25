import * as fc from 'fast-check';
import { expect, test } from 'vitest';
import {
  applyEdit,
  emptyContent,
  entryContent,
  isHidden,
  matchesSearch,
  MAX_TEXT,
  replacedMeanwhile,
  storedContent,
  trimHistory,
  withHidden,
  type EntryContent,
} from './entry-content.ts';
import { mergeContent } from './merge.ts';
import { checkPasswords } from './security-check.ts';
import { splitLinks } from './text-links.ts';

const note = (notes: string, title = 'Alarm'): EntryContent => ({
  ...emptyContent('note', 1),
  title,
  notes,
});

test('every earlier text of a note is kept', () => {
  const first = note('one');
  const second = applyEdit(first, { ...first, notes: 'two' }, 5);
  const third = applyEdit(second, { ...second, notes: 'three' }, 6);
  expect(third.history).toEqual([
    { fieldId: 'notes', value: 'one', replacedAt: 5 },
    { fieldId: 'notes', value: 'two', replacedAt: 6 },
  ]);
  expect(applyEdit(third, { ...third, title: 'Other' }, 7).history).toHaveLength(2);
});

test('two people change one note: both texts are kept, and it is said', () => {
  const base = note('base');
  const mine = applyEdit(base, { ...base, notes: 'mine' }, 5);
  const theirs = applyEdit(base, { ...base, notes: 'theirs' }, 4);
  const merged = mergeContent(base, mine, theirs, 5);
  expect(merged.notes).toBe('mine');
  expect(merged.history.map(({ value }) => value).sort()).toEqual(['base', 'theirs']);
  expect(replacedMeanwhile(base, merged).map(({ value }) => value)).toEqual(['theirs']);
  // An edit nobody disturbed is no reason to say anything.
  expect(replacedMeanwhile(base, mine)).toEqual([]);
});

test('earlier values never make an entry too large, and the newest one always stays', () => {
  const large = (sign: string) => note(sign.repeat(MAX_TEXT));
  let content = large('ä');
  for (let i = 0; i < 6; i++)
    content = applyEdit(
      content,
      { ...content, notes: (i % 2 === 0 ? 'ö' : 'ü').repeat(MAX_TEXT) },
      10 + i,
    );
  expect(content.history.at(-1)?.replacedAt).toBe(15);
  expect(content.history.length).toBeLessThan(4);
  expect(new TextEncoder().encode(JSON.stringify(content)).length).toBeLessThan(700 * 1024);

  // Larger than what is meant for earlier values, but replaced just now.
  const both = [1, 2, 3].map((i) => ({
    fieldId: `f${i}`,
    value: '好'.repeat(90_000),
    replacedAt: 9,
  }));
  expect(trimHistory({ ...note('x'), history: both }, 9).history).toHaveLength(3);
  expect(trimHistory({ ...note('x'), history: both }, 10).history).toHaveLength(1);
});

test('A47 a text over the limit is refused, not cut off', () => {
  expect(entryContent.safeParse(note('x'.repeat(MAX_TEXT))).success).toBe(true);
  for (const schema of [entryContent, storedContent])
    expect(schema.safeParse(note('x'.repeat(MAX_TEXT + 1))).success).toBe(false);
});

test('the search finds the text of a note, but not of a hidden one, a login or a secret', () => {
  const open = note('The code is behind the PICTURE');
  expect(matchesSearch(open, 'picture alarm')).toBe(true);
  const hidden = withHidden(open, true, 5);
  expect(isHidden(hidden)).toBe(true);
  expect(entryContent.safeParse(hidden).success).toBe(true);
  expect(matchesSearch(hidden, 'picture')).toBe(false);
  expect(matchesSearch(hidden, 'yes')).toBe(false);
  expect(matchesSearch(hidden, 'alarm')).toBe(true);
  expect(isHidden(withHidden(hidden, false, 6))).toBe(false);
  expect(matchesSearch({ ...open, type: 'login' }, 'picture')).toBe(false);
});

test('hiding a note survives a change of its text elsewhere, and is no earlier value', () => {
  const base = note('base');
  const hidden = applyEdit(base, withHidden(base, true, 5), 5);
  const changed = applyEdit(base, { ...base, notes: 'new' }, 6);
  for (const merged of [
    mergeContent(base, hidden, changed, 7),
    mergeContent(base, changed, hidden, 7),
  ]) {
    expect(isHidden(merged)).toBe(true);
    expect(merged.notes).toBe('new');
  }
  const shown = applyEdit(hidden, withHidden(hidden, false, 8), 8);
  expect(shown.history).toEqual([]);
});

test('a note is never part of the password review', () => {
  const field = { id: 'password', kind: 'secret' as const, value: '1234', changedAt: 1 };
  const report = checkPasswords([{ id: 'n', content: { ...note('1234'), fields: [field] } }], 9e12);
  expect(report).toMatchObject({ checked: 0, weak: [], old: [], reused: [] });
});

test('A46 only http and https addresses become links', () => {
  const links = (text: string) => splitLinks(text).flatMap(({ href }) => href ?? []);
  expect(links('See https://a.example/x?y=1, (http://b.example) and HTTPS://C.example.')).toEqual([
    'https://a.example/x?y=1',
    'http://b.example/',
    'https://c.example/',
  ]);
  expect(links('https://a.example/wiki/Lock_(tool)')).toEqual([
    'https://a.example/wiki/Lock_(tool)',
  ]);
  for (const text of [
    'javascript:alert(1)',
    'javascript://https/%0aalert(1)',
    'data:text/html,<script>alert(1)</script>',
    'file:///c:/x',
    'xhttps://a.example',
    'https://bank.example@evil.example/',
    'https://user:pw@evil.example/',
    'https://a.example/\u202emoc.elpmaxe',
    'https://',
  ])
    expect(links(text), text).toEqual([]);
});

test('A46 the parts of a text are always exactly the text', async () => {
  const piece = fc.constantFrom(
    'https://a.example',
    'http://',
    ' ',
    '\n',
    '<b>',
    'javascript:',
    ')',
    '.',
  );
  await fc.assert(
    fc.property(fc.array(fc.oneof(piece, fc.string())), (pieces) => {
      const text = pieces.join('');
      const parts = splitLinks(text);
      expect(parts.map((part) => part.text).join('')).toBe(text);
      for (const { href } of parts) if (href !== null) expect(href).toMatch(/^https?:\/\//);
    }),
  );
});

test('A48 a deleted earlier value does not come back through a device that still has it', () => {
  const first = note('one');
  const base = applyEdit(applyEdit(first, { ...first, notes: 'two' }, 5), note('three'), 6);
  const [one, two] = base.history;
  if (one === undefined || two === undefined) throw new Error('no history');
  const without = { ...base, history: [two] };
  const edited = applyEdit(base, { ...base, notes: 'four' }, 7);
  for (const merged of [
    mergeContent(base, edited, without, 8),
    mergeContent(base, without, edited, 8),
  ])
    expect(merged.history.map(({ value }) => value)).toEqual(['two', 'three']);
  // Deleted on both sides, and everything deleted while somebody added one.
  expect(mergeContent(base, without, without, 8).history).toEqual([two]);
  const none = { ...base, history: [] };
  expect(mergeContent(base, none, edited, 8).history).toMatchObject([{ value: 'three' }]);
});
