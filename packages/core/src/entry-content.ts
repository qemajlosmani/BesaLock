import * as z from 'zod';

/** Highest content schema this client understands. Newer content is shown read-only. */
export const CONTENT_SCHEMA = 2;

const time = z.int().nonnegative();
const shortText = z.string().max(1000);
/** Characters in a note, and in any other text of an entry. */
export const MAX_TEXT = 100_000;
const longText = z.string().max(MAX_TEXT);
/** Bytes of earlier values that travel with an entry. A box holds at most 1 MiB. */
const MAX_HISTORY = 400 * 1024;

export const entryType = z.enum(['login', 'note', 'card']);
export type EntryType = z.infer<typeof entryType>;

export const fieldKind = z.enum(['text', 'secret', 'totp', 'date']);
export type FieldKind = z.infer<typeof fieldKind>;

export const entryField = z.strictObject({
  id: z.string().min(1).max(64),
  /** Only fields the user added carry a label. The fixed ones are named by the interface. */
  label: shortText.optional(),
  kind: fieldKind,
  value: longText,
  changedAt: time,
});
export type EntryField = z.infer<typeof entryField>;

/** `fieldId` is a field, or `title`, `notes` or `group` for values that lost in a merge. */
export const historyList = z
  .array(z.strictObject({ fieldId: z.string().max(64), value: longText, replacedAt: time }))
  .max(1000);

const parts = {
  type: entryType,
  title: shortText,
  fields: z
    .array(entryField)
    .max(100)
    .refine((fields) => new Set(fields.map((f) => f.id)).size === fields.length),
  urls: z.array(z.string().max(4000)).max(50),
  notes: longText,
  tags: z.array(z.string().max(100)).max(50),
  history: historyList,
};

/** What is inside box 05, see docs/data-formats.md, "Entry content". */
export const entryContent = z.strictObject({
  schema: z.literal(CONTENT_SCHEMA),
  ...parts,
  /** The group the entry is sorted into. Null: directly in the vault. */
  groupId: z.string().min(1).max(64).nullable(),
});
export type EntryContent = z.infer<typeof entryContent>;

/** Also takes entries from before there were groups. They are written anew when changed. */
export const storedContent = z.union([
  entryContent,
  z
    .strictObject({ schema: z.literal(1), ...parts })
    .transform((old): EntryContent => ({ ...old, schema: CONTENT_SCHEMA, groupId: null })),
]);

/** Fields every new entry of a type starts with. */
export const FIXED_FIELDS: Record<EntryType, readonly { id: string; kind: FieldKind }[]> = {
  login: [
    { id: 'username', kind: 'text' },
    { id: 'password', kind: 'secret' },
    { id: 'totp', kind: 'totp' },
  ],
  note: [],
  card: [
    { id: 'holder', kind: 'text' },
    { id: 'number', kind: 'secret' },
    { id: 'expires', kind: 'text' },
    { id: 'cvc', kind: 'secret' },
    { id: 'pin', kind: 'secret' },
  ],
};

export function emptyContent(type: EntryType, now: number): EntryContent {
  return {
    schema: CONTENT_SCHEMA,
    type,
    title: '',
    fields: FIXED_FIELDS[type].map((field) => ({ ...field, value: '', changedAt: now })),
    urls: type === 'login' ? [''] : [],
    notes: '',
    tags: [],
    history: [],
    groupId: null,
  };
}

export function fieldValue(content: EntryContent, id: string): string {
  return content.fields.find((field) => field.id === id)?.value ?? '';
}

/**
 * A note can hide its text until it is clicked. This is an ordinary field, so that the format
 * stays the same and older clients keep it.
 */
export const HIDDEN_FIELD = 'hidden';
export const isHidden = (content: EntryContent): boolean =>
  content.type === 'note' && fieldValue(content, HIDDEN_FIELD) === 'yes';
export function withHidden(content: EntryContent, hidden: boolean, now: number): EntryContent {
  const fields = content.fields.filter((field) => field.id !== HIDDEN_FIELD);
  if (hidden) fields.push({ id: HIDDEN_FIELD, kind: 'text', value: 'yes', changedAt: now });
  return { ...content, fields };
}

/** Line under the title in lists. Never a secret. */
export function subtitle(content: EntryContent): string {
  if (content.type === 'login') return fieldValue(content, 'username');
  if (content.type === 'card') return fieldValue(content, 'holder');
  return '';
}

/**
 * Leaves out the oldest earlier values when there are too many or they are too large. What was
 * replaced just `now` always stays: a change must never disappear without a trace.
 */
export function trimHistory(content: EntryContent, now: number): EntryContent {
  const sizes = content.history.map(
    (item) => new TextEncoder().encode(JSON.stringify(item)).length + 1,
  );
  let size = sizes.reduce((sum, own) => sum + own, 0);
  let from = 0;
  while (
    (size > MAX_HISTORY || content.history.length - from > 1000) &&
    content.history[from]?.replacedAt !== now
  )
    size -= sizes[from++] ?? 0;
  return from === 0 ? content : { ...content, history: content.history.slice(from) };
}

/**
 * Turns an edited copy into the content to save: stamps changed fields and keeps the
 * replaced secrets and texts in the history, so that no old value is lost.
 */
export function applyEdit(before: EntryContent, edited: EntryContent, now: number): EntryContent {
  const history = [...before.history];
  const keep = (fieldId: string, value: string) => {
    if (value !== '' && fieldId !== HIDDEN_FIELD) history.push({ fieldId, value, replacedAt: now });
  };
  const fields = edited.fields.map((field) => {
    const old = before.fields.find((f) => f.id === field.id);
    if (old !== undefined && old.value === field.value) {
      return { ...field, changedAt: old.changedAt };
    }
    if (old !== undefined) keep(field.id, old.value);
    return { ...field, changedAt: now };
  });
  for (const old of before.fields) {
    if (!edited.fields.some((field) => field.id === old.id)) keep(old.id, old.value);
  }
  if (before.notes !== edited.notes) keep('notes', before.notes);
  return trimHistory({ ...edited, fields, history }, now);
}

/**
 * What somebody else changed while this entry was being edited, so that the person can be told.
 * `base` is the state the edit started from.
 */
export const replacedMeanwhile = (
  base: EntryContent,
  saved: EntryContent,
): EntryContent['history'] =>
  saved.history.filter(({ fieldId, value, replacedAt }) => {
    if (fieldId === 'group') return false;
    const before =
      fieldId === 'title' || fieldId === 'notes' ? base[fieldId] : fieldValue(base, fieldId);
    return (
      value !== before &&
      !base.history.some(
        (old) => old.fieldId === fieldId && old.value === value && old.replacedAt === replacedAt,
      )
    );
  });

/**
 * Does the entry match a search? The text of a note counts. Secrets are never searched, and
 * neither is the text of a hidden note.
 */
export function matchesSearch(content: EntryContent, query: string): boolean {
  const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const text = [
    content.title,
    ...content.urls,
    ...content.tags,
    ...content.fields.filter((f) => f.kind === 'text' && f.id !== HIDDEN_FIELD).map((f) => f.value),
    content.type === 'note' && !isHidden(content) ? content.notes : '',
  ]
    .join('\n')
    .toLocaleLowerCase();
  return words.every((word) => text.includes(word));
}

/** Exact host of a web address, or undefined. Only http and https count. */
export function hostOf(url: string): string | undefined {
  const parsed = URL.parse(url.includes('://') ? url : `https://${url}`);
  if (parsed === null || !['http:', 'https:'].includes(parsed.protocol)) return undefined;
  return parsed.host === '' ? undefined : parsed.host;
}
