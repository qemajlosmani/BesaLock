import * as fc from 'fast-check';
import { expect, test } from 'vitest';
import { applyEdit, emptyContent, storedContent } from './entry-content.ts';
import {
  arrangeGroups,
  favouritesContent,
  groupContent,
  groupsBelow,
  MAX_GROUP_DEPTH,
  mayPlaceGroup,
  mergeItems,
  type GroupContent,
} from './groups.ts';
import { mergeContent } from './merge.ts';

const group = (id: string, parentId: string | null, name = id) => ({ id, name, parentId });
const content = (name: string, parentId: string | null): GroupContent => ({
  schema: 2,
  type: 'group',
  name,
  parentId,
  history: [],
});

test('a tree keeps its shape, parents first and sorted by name', () => {
  const nodes = arrangeGroups([
    group('3', '1', 'Instagram'),
    group('1', null, 'Social'),
    group('2', '1', 'Facebook'),
    group('4', null, 'Marketplaces'),
  ]);
  expect(nodes.map((n) => [n.path.join('/'), n.depth])).toEqual([
    ['Marketplaces', 1],
    ['Social', 1],
    ['Social/Facebook', 2],
    ['Social/Instagram', 2],
  ]);
  expect([...groupsBelow(nodes, '1')].sort()).toEqual(['1', '2', '3']);
});

test('A38: A moved into B while B is moved into A: both stay, on every device the same way', () => {
  const groups = [group('b', 'a'), group('a', 'b'), group('c', 'b')];
  const nodes = arrangeGroups(groups);
  expect(nodes).toEqual(arrangeGroups(groups.toReversed()));
  expect(nodes.map((n) => n.path.join('/'))).toEqual(['a', 'a/b', 'a/b/c']);
});

test('a group whose parent is gone moves to the top', () => {
  expect(arrangeGroups([group('a', 'gone')])).toMatchObject([{ id: 'a', parentId: null }]);
});

test('whatever is stored becomes a real tree with every group in it', async () => {
  const ids = Array.from({ length: 12 }, (_, i) => `g${i}`);
  const groups = fc.tuple(
    ...ids.map((id) =>
      fc.record({
        id: fc.constant(id),
        name: fc.string(),
        parentId: fc.option(fc.constantFrom(...ids, 'gone')),
      }),
    ),
  );
  await fc.assert(
    fc.property(groups, (stored) => {
      const nodes = arrangeGroups(stored);
      expect(new Set(nodes.map((n) => n.id))).toEqual(new Set(ids));
      expect(nodes).toHaveLength(ids.length);
      const seen = new Map<string | null, number>([[null, 0]]);
      for (const { id, parentId, depth } of nodes) {
        // The parent came before, so there is no loop.
        expect(depth).toBe((seen.get(parentId) ?? NaN) + 1);
        expect(depth).toBeLessThanOrEqual(MAX_GROUP_DEPTH);
        seen.set(id, depth);
      }
    }),
  );
});

test('a group fits neither into itself nor below the limit', () => {
  const chain = Array.from({ length: MAX_GROUP_DEPTH }, (_, i) =>
    group(`${i}`, i === 0 ? null : `${i - 1}`),
  );
  const nodes = arrangeGroups([...chain, group('x', null), group('y', 'x')]);
  expect(mayPlaceGroup(nodes, '0', '3')).toBe(false);
  expect(mayPlaceGroup(nodes, '0', '0')).toBe(false);
  expect(mayPlaceGroup(nodes, null, '7')).toBe(false);
  expect(mayPlaceGroup(nodes, null, '6')).toBe(true);
  expect(mayPlaceGroup(nodes, 'x', '6')).toBe(false);
  expect(mayPlaceGroup(nodes, 'x', '5')).toBe(true);
  expect(mayPlaceGroup(nodes, 'x', 'gone')).toBe(false);
});

test('a new name and a new place from two devices are both kept, a lost name stays findable', () => {
  const base = content('Shops', null);
  const moved = { ...base, parentId: 'p' };
  expect(mergeItems(base, { ...base, name: 'Markets' }, moved, 5)).toEqual({
    ...moved,
    name: 'Markets',
  });
  expect(mergeItems(base, { ...base, name: 'Mine' }, { ...base, name: 'Theirs' }, 5)).toEqual({
    ...base,
    name: 'Mine',
    history: [{ fieldId: 'name', value: 'Theirs', replacedAt: 5 }],
  });
});

test('favourites from two devices are joined, removed ones stay removed', () => {
  const marks = (...entryIds: string[]) =>
    favouritesContent.parse({ schema: 2, type: 'favourites', ownerId: 'u', entryIds });
  expect(mergeItems(marks('a', 'b'), marks('a', 'b', 'c'), marks('b', 'd'), 5)).toEqual(
    marks('b', 'd', 'c'),
  );
  expect(mergeItems(marks(), marks(), { ...marks(), ownerId: 'other' }, 5)).toBeUndefined();
});

test('different kinds of things are never joined', () => {
  const entry = emptyContent('note', 1);
  expect(mergeItems(entry, entry, content('x', null), 5)).toBeUndefined();
});

test('names are limited and never empty', () => {
  expect(groupContent.safeParse(content('  ', null)).success).toBe(false);
  expect(groupContent.safeParse(content('x'.repeat(101), null)).success).toBe(false);
});

test('entries from before there were groups can still be read', () => {
  const now = { ...emptyContent('login', 1), title: 'Old' };
  const { groupId, ...rest } = now;
  expect(groupId).toBeNull();
  expect(storedContent.parse({ ...rest, schema: 1 })).toEqual(now);
  // Exactly the old shape: anything else with this number was not written by us.
  expect(storedContent.safeParse({ ...now, schema: 1 }).success).toBe(false);
});

test('an entry moved on two devices goes to one group, and the other place is remembered', () => {
  const base = emptyContent('login', 1);
  const to = (groupId: string) => applyEdit(base, { ...base, groupId }, 2);
  expect(mergeContent(base, { ...base, title: 'New' }, to('a'), 5)).toMatchObject({
    title: 'New',
    groupId: 'a',
  });
  expect(mergeContent(base, to('mine'), to('theirs'), 5)).toMatchObject({
    groupId: 'mine',
    history: [{ fieldId: 'group', value: 'theirs' }],
  });
});
