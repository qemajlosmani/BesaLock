import * as fc from 'fast-check';
import { expect, test } from 'vitest';
import { applyEdit, emptyContent, entryContent, type EntryContent } from './entry-content.ts';
import { mergeContent } from './merge.ts';

const base: EntryContent = {
  ...emptyContent('login', 1),
  title: 'Hosting',
  urls: ['https://a.example'],
  tags: ['x', 'y'],
};
const set = (content: EntryContent, id: string, value: string, at: number) =>
  applyEdit(
    content,
    { ...content, fields: content.fields.map((f) => (f.id === id ? { ...f, value } : f)) },
    at,
  );
const value = (content: EntryContent, id: string) => content.fields.find((f) => f.id === id)?.value;

test('changes to different fields are both kept', () => {
  const merged = mergeContent(
    base,
    set(base, 'username', 'anna', 5),
    set(base, 'password', 'p', 4),
    9,
  );
  expect(value(merged, 'username')).toBe('anna');
  expect(value(merged, 'password')).toBe('p');
  expect(merged.history).toEqual([]);
});

test('the newer value of a field wins and the other one goes into the history', () => {
  const [mine, theirs] = [set(base, 'password', 'mine', 5), set(base, 'password', 'theirs', 7)];
  const merged = mergeContent(base, mine, theirs, 9);
  expect(value(merged, 'password')).toBe('theirs');
  expect(merged.history).toEqual([{ fieldId: 'password', value: 'mine', replacedAt: 9 }]);
});

test('lists keep additions from both sides and removals', () => {
  const merged = mergeContent(
    base,
    { ...base, tags: ['x', 'y', 'mine'] },
    { ...base, tags: ['y', 'theirs'] },
    9,
  );
  expect(merged.tags.sort()).toEqual(['mine', 'theirs', 'y']);
});

test('a field removed on one side but changed on the other stays', () => {
  const removed = { ...base, fields: base.fields.filter((f) => f.id !== 'username') };
  expect(value(mergeContent(base, removed, set(base, 'username', 'new', 5), 9), 'username')).toBe(
    'new',
  );
  expect(value(mergeContent(base, removed, base, 9), 'username')).toBeUndefined();
});

test('no value ever disappears silently', async () => {
  const word = fc.string({ minLength: 1, maxLength: 5 });
  const edits = fc.record({
    title: fc.option(word),
    notes: fc.option(word),
    username: fc.option(word),
    password: fc.option(word),
    at: fc.integer({ min: 2, max: 100 }),
  });
  const apply = (e: {
    title: string | null;
    notes: string | null;
    username: string | null;
    password: string | null;
    at: number;
  }) => {
    let content = { ...base, title: e.title ?? base.title, notes: e.notes ?? base.notes };
    if (e.username !== null) content = set(content, 'username', e.username, e.at);
    if (e.password !== null) content = set(content, 'password', e.password, e.at);
    return content;
  };
  await fc.assert(
    fc.property(edits, edits, (a, b) => {
      const [mine, theirs] = [apply(a), apply(b)];
      const merged = mergeContent(base, mine, theirs, 200);
      expect(entryContent.safeParse(merged).success).toBe(true);
      const kept = (id: string, text: string) =>
        [merged.title, merged.notes, value(merged, id)].includes(text) ||
        merged.history.some((h) => h.fieldId === id && h.value === text);
      for (const side of [a, b])
        for (const id of ['title', 'notes', 'username', 'password'] as const)
          if (side[id] !== null) expect(kept(id, side[id])).toBe(true);
    }),
  );
});
