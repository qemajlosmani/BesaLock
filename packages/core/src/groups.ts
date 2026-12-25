import * as z from 'zod';
import { CONTENT_SCHEMA, historyList, type EntryContent } from './entry-content.ts';
import { mergeContent } from './merge.ts';

/**
 * Groups and favourites are stored like entries: encrypted, signed, versioned and padded. The
 * server cannot tell them from entries. See docs/data-formats.md, "Groups" and "Favourites".
 */
const itemId = z.string().min(1).max(64);
export const MAX_GROUP_DEPTH = 8;
const MAX_NAME = 100;

/**
 * Makes a way that fits from the folder names of another program. What lies deeper than the limit
 * is written into the name of the last group, so that no folder is lost.
 */
export function cleanPath(names: readonly string[]): string[] {
  const kept = names.map((name) => name.trim()).filter(Boolean);
  const last = kept.slice(MAX_GROUP_DEPTH - 1).join(' / ');
  return [...kept.slice(0, MAX_GROUP_DEPTH - 1), last]
    .map((name) =>
      name
        .slice(0, MAX_NAME)
        .replace(/[\uD800-\uDBFF]$/, '')
        .trim(),
    )
    .filter(Boolean);
}

export const groupContent = z.strictObject({
  schema: z.literal(CONTENT_SCHEMA),
  type: z.literal('group'),
  name: z.string().trim().min(1).max(MAX_NAME),
  /** Null: directly in the vault. */
  parentId: itemId.nullable(),
  /** Names and places that lost when two devices changed the group at the same time. */
  history: historyList,
});
export type GroupContent = z.infer<typeof groupContent>;

/** Belongs to one person. Kept in a vault only this person uses. */
export const favouritesContent = z.strictObject({
  schema: z.literal(CONTENT_SCHEMA),
  type: z.literal('favourites'),
  ownerId: itemId,
  entryIds: z.array(itemId).max(5000),
});
export type FavouritesContent = z.infer<typeof favouritesContent>;

export type ItemContent = EntryContent | GroupContent | FavouritesContent;
export const isEntry = (item: ItemContent | null): item is EntryContent =>
  item !== null && item.type !== 'group' && item.type !== 'favourites';

/** Undefined when the two are different kinds of things, which no honest client produces. */
export function mergeItems(
  base: ItemContent,
  mine: ItemContent,
  theirs: ItemContent,
  now: number,
): ItemContent | undefined {
  if (isEntry(base) && isEntry(mine) && isEntry(theirs))
    return mergeContent(base, mine, theirs, now);
  if (base.type === 'group' && mine.type === 'group' && theirs.type === 'group') {
    const history = [...theirs.history];
    const pick = <K extends 'name' | 'parentId'>(key: K): GroupContent[K] => {
      if (mine[key] === base[key] || mine[key] === theirs[key]) return theirs[key];
      if (theirs[key] !== base[key])
        history.push({ fieldId: key, value: theirs[key] ?? '', replacedAt: now });
      return mine[key];
    };
    const merged = { ...theirs, name: pick('name'), parentId: pick('parentId') };
    return { ...merged, history: history.slice(-1000) };
  }
  if (
    base.type === 'favourites' &&
    mine.type === 'favourites' &&
    theirs.type === 'favourites' &&
    mine.ownerId === theirs.ownerId
  ) {
    const ids = [...new Set([...theirs.entryIds, ...mine.entryIds])];
    const kept = (id: string) => mine.entryIds.includes(id) && theirs.entryIds.includes(id);
    return { ...theirs, entryIds: ids.filter((id) => kept(id) || !base.entryIds.includes(id)) };
  }
  return undefined;
}

export interface GroupNode {
  id: string;
  name: string;
  /** Where the group is shown. Can differ from the stored parent, see `arrangeGroups`. */
  parentId: string | null;
  /** 1 for a group directly in the vault. */
  depth: number;
  /** Names from the top down to this group. */
  path: string[];
}

/**
 * Puts the groups of one vault into a tree, parents before children, sorted by name. Two devices
 * can together make something that is no tree. Every client repairs it in the same way, without
 * writing anything:
 * - The parent is gone: the group is shown at the top.
 * - A loop: the group with the smallest ID in it is shown at the top.
 * - Too deep: the group is shown beside its parent.
 */
export function arrangeGroups(
  groups: readonly { id: string; name: string; parentId: string | null }[],
): GroupNode[] {
  const byId = new Map(groups.map((group) => [group.id, group]));
  const parents = new Map<string, string | null>();
  for (const { id, parentId } of byId.values())
    parents.set(id, parentId !== null && byId.has(parentId) ? parentId : null);

  const checked = new Set<string>();
  for (const start of parents.keys()) {
    const seen = new Set<string>();
    let at: string | null = start;
    while (at !== null && !checked.has(at) && !seen.has(at)) {
      seen.add(at);
      at = parents.get(at) ?? null;
    }
    if (at !== null && seen.has(at)) {
      const way = [...seen];
      const loop = way.slice(way.indexOf(at));
      parents.set(
        loop.reduce((a, b) => (a < b ? a : b)),
        null,
      );
    }
    for (const id of seen) checked.add(id);
  }

  const children = new Map<string | null, string[]>();
  for (const [id, parent] of parents) children.set(parent, [...(children.get(parent) ?? []), id]);
  const nameOf = (id: string) => byId.get(id)?.name ?? '';
  const sorted = (ids: string[]) =>
    ids.sort((a, b) => nameOf(a).localeCompare(nameOf(b)) || (a < b ? -1 : 1));
  const nodes: GroupNode[] = [];
  const place = (id: string, parentId: string | null, depth: number, above: string[]) => {
    const path = [...above, nameOf(id)];
    nodes.push({ id, name: nameOf(id), parentId, depth, path });
    const inner = sorted(children.get(id) ?? []);
    if (depth < MAX_GROUP_DEPTH) for (const next of inner) place(next, id, depth + 1, path);
    else deep.push(...inner.map((next) => ({ id: next, parentId, above })));
  };
  const deep: { id: string; parentId: string | null; above: string[] }[] = [];
  for (const id of sorted(children.get(null) ?? [])) {
    place(id, null, 1, []);
    for (let next = deep.pop(); next !== undefined; next = deep.pop())
      place(next.id, next.parentId, MAX_GROUP_DEPTH, next.above);
  }
  return nodes;
}

/** The group and everything below it. */
export function groupsBelow(
  nodes: readonly { id: string; parentId: string | null }[],
  id: string,
): Set<string> {
  const found = new Set([id]);
  // Parents come before children, so one pass is enough.
  for (const node of nodes)
    if (node.parentId !== null && found.has(node.parentId)) found.add(node.id);
  return found;
}

/** May the group go there? Not into itself, and not deeper than the limit. */
export function mayPlaceGroup(
  nodes: readonly GroupNode[],
  id: string | null,
  parentId: string | null,
): boolean {
  const parent = nodes.find((node) => node.id === parentId);
  if (parentId !== null && parent === undefined) return false;
  const depth = (parent?.depth ?? 0) + 1;
  if (id === null) return depth <= MAX_GROUP_DEPTH;
  const moved = groupsBelow(nodes, id);
  if (parentId !== null && moved.has(parentId)) return false;
  const inside = nodes.filter((node) => moved.has(node.id)).map((node) => node.depth);
  const own = nodes.find((node) => node.id === id)?.depth ?? 1;
  return depth + Math.max(own, ...inside) - own <= MAX_GROUP_DEPTH;
}
