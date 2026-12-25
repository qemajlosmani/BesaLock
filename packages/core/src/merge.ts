import { HIDDEN_FIELD, trimHistory, type EntryContent, type EntryField } from './entry-content.ts';

type HistoryItem = EntryContent['history'][number];
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Keeps what either side added and drops only what a side removed. */
function mergeLists(base: string[], mine: string[], theirs: string[]): string[] {
  const all = [...new Set([...theirs, ...mine])];
  return all.filter((item) => {
    const kept = mine.includes(item) && theirs.includes(item);
    return kept || !base.includes(item);
  });
}

/**
 * Joins two changes that started from the same version. `theirs` was saved first. Every value
 * that loses goes into the history, so that no change disappears silently.
 */
export function mergeContent(
  base: EntryContent,
  mine: EntryContent,
  theirs: EntryContent,
  now: number,
): EntryContent {
  const lost: HistoryItem[] = [];
  const lose = (fieldId: string, value: string) => {
    if (value !== '' && fieldId !== HIDDEN_FIELD) lost.push({ fieldId, value, replacedAt: now });
  };
  const text = (id: 'title' | 'notes'): string => {
    if (mine[id] === base[id] || mine[id] === theirs[id]) return theirs[id];
    if (theirs[id] !== base[id]) lose(id, theirs[id]);
    return mine[id];
  };

  // Before the history is put together, because a conflict adds to it.
  const title = text('title');
  const notes = text('notes');

  let { groupId } = theirs;
  if (mine.groupId !== base.groupId && mine.groupId !== theirs.groupId) {
    if (theirs.groupId !== base.groupId) lose('group', theirs.groupId ?? '');
    groupId = mine.groupId;
  }

  const find = (content: EntryContent, id: string) => content.fields.find((f) => f.id === id);
  const ids = new Set([...theirs.fields, ...mine.fields].map((f) => f.id));
  const fields: EntryField[] = [];
  for (const id of ids) {
    const [before, own, other] = [find(base, id), find(mine, id), find(theirs, id)];
    if (own === undefined || other === undefined) {
      const left = own ?? other;
      // Removed on one side: stays removed unless the other side changed it meanwhile.
      if (left !== undefined && (before === undefined || left.value !== before.value))
        fields.push(left);
    } else if (own.value === other.value || own.value === before?.value) {
      fields.push(other);
    } else if (other.value === before?.value) {
      fields.push(own);
    } else {
      const ownWins = own.changedAt >= other.changedAt;
      lose(id, ownWins ? other.value : own.value);
      fields.push(ownWins ? own : other);
    }
  }

  // An earlier value that one side deleted stays deleted, whatever the other side still knows.
  const has = (list: HistoryItem[], item: HistoryItem) => list.some((known) => same(known, item));
  const isDeleted = (item: HistoryItem) =>
    has(base.history, item) && !(has(mine.history, item) && has(theirs.history, item));
  // Both sides replaced the same earlier value: it is listed once.
  const added = mine.history.filter((item) => !has(base.history, item));
  const theirHistory = theirs.history.filter(
    (item) =>
      has(base.history, item) ||
      !added.some((own) => own.fieldId === item.fieldId && own.value === item.value),
  );
  const history: HistoryItem[] = [];
  for (const item of [...theirHistory, ...mine.history, ...lost])
    if (!has(history, item) && !isDeleted(item)) history.push(item);
  history.sort((a, b) => a.replacedAt - b.replacedAt);

  const joined: EntryContent = {
    schema: theirs.schema,
    type: theirs.type,
    title,
    fields: fields.slice(0, 100),
    urls: mergeLists(base.urls, mine.urls, theirs.urls).slice(0, 50),
    notes,
    tags: mergeLists(base.tags, mine.tags, theirs.tags).slice(0, 50),
    history,
    groupId,
  };
  return trimHistory(joined, now);
}
