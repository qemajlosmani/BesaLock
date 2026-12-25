import * as z from 'zod';
import {
  emptyContent,
  entryContent,
  storedContent,
  type EntryContent,
  type EntryField,
} from './entry-content.ts';
import { arrangeGroups, cleanPath, groupContent } from './groups.ts';

/**
 * Reads export files of other password managers. A file is untrusted: sizes are limited, every
 * entry has to pass the same schema as our own, and nothing in it is ever executed or fetched.
 */
export const MAX_IMPORT = 20 * 1024 * 1024;
const MAX_ENTRIES = 10_000;
const MAX_FOLDERS = 1000;

export interface ImportedEntry {
  content: EntryContent;
  /** Names of the groups from the top down. Empty: directly in the vault. */
  path: string[];
}
export interface ImportResult {
  entries: ImportedEntry[];
  /** Groups to create even when no entry is in them. Only our own export knows such. */
  groups: string[][];
  /** Rows that could not be read. Told to the person, never dropped quietly. */
  skipped: number;
}

interface Draft {
  type: EntryContent['type'];
  title: string;
  values?: Record<string, string>;
  custom?: { label: string; value: string; secret: boolean }[];
  urls?: string[];
  notes?: string;
  tags?: string[];
  folder?: string[];
  oldPasswords?: { value: string; at: number }[];
}

/** Programs without a type for notes save them as a login with nothing but text. */
const typeOf = ({ values = {}, urls = [], notes = '' }: Omit<Draft, 'type' | 'title'>) =>
  notes.trim() !== '' && [...Object.values(values), ...urls].every((text) => text.trim() === '')
    ? 'note'
    : 'login';

function toContent(draft: Draft, now: number): EntryContent | undefined {
  const { values = {}, urls = [], tags = [], oldPasswords = [] } = draft;
  const custom = [...(draft.custom ?? [])];
  // A note has no fields of its own for these, and nothing may be lost.
  if (draft.type === 'note')
    for (const [label, value] of Object.entries(values))
      custom.push({ label, value, secret: label !== 'username' });
  const base = emptyContent(draft.type, now);
  const extra = custom
    .filter((field) => field.value !== '')
    .map(({ label, value, secret }, i): EntryField => ({
      id: `import-${i + 1}`,
      label,
      kind: secret ? 'secret' : 'text',
      value,
      changedAt: now,
    }));
  const content = entryContent.safeParse({
    ...base,
    title: draft.title.trim() || urls[0] || '?',
    fields: [...base.fields.map((f) => ({ ...f, value: values[f.id] ?? '' })), ...extra],
    urls: [...new Set(urls.map((url) => url.trim()).filter(Boolean))],
    notes: draft.notes ?? '',
    tags: [...new Set(tags.map((tag) => tag.trim()).filter(Boolean))],
    history: oldPasswords
      .filter(({ value }) => value !== '')
      .map(({ value, at }) => ({ fieldId: 'password', value, replacedAt: at })),
  });
  return content.success ? content.data : undefined;
}

function collect(drafts: (Draft | undefined)[], now: number): ImportResult | undefined {
  if (drafts.length === 0 || drafts.length > MAX_ENTRIES) return undefined;
  const entries = drafts.flatMap((draft) => {
    const content = draft && toContent(draft, now);
    return content === undefined ? [] : [{ content, path: cleanPath(draft?.folder ?? []) }];
  });
  if (new Set(entries.map(({ path }) => JSON.stringify(path))).size > MAX_FOLDERS) return undefined;
  return { entries, groups: [], skipped: drafts.length - entries.length };
}

/** Undefined when the file is damaged, too large or of a kind we do not know. */
export function readImport(file: Uint8Array, now: number): ImportResult | undefined {
  if (file.length > MAX_IMPORT) return undefined;
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(file);
  } catch {
    // Older Windows programs save in the local character set.
    text = new TextDecoder('windows-1252').decode(file);
  }
  const start = text.trimStart()[0];
  const drafts =
    start === '{' ? fromBitwarden(text) : start === '<' ? fromKeePass(text, now) : fromTable(text);
  return drafts && collect(drafts, now);
}

// ------------------------------------------------------------------ Bitwarden JSON

const optional = z.string().nullish();
const bitwardenItem = z.object({
  type: z.int(),
  name: optional,
  notes: optional,
  folderId: optional,
  collectionIds: z.array(z.string()).nullish(),
  fields: z.array(z.object({ name: optional, value: optional, type: z.int() })).nullish(),
  passwordHistory: z.array(z.object({ password: optional, lastUsedDate: optional })).nullish(),
  login: z
    .object({
      username: optional,
      password: optional,
      totp: optional,
      uris: z.array(z.object({ uri: optional })).nullish(),
    })
    .nullish(),
  card: z.record(z.string(), z.string().nullable()).nullish(),
  identity: z.record(z.string(), z.string().nullable()).nullish(),
  sshKey: z.record(z.string(), z.string().nullable()).nullish(),
});
const named = z.array(z.object({ id: z.string(), name: z.string() })).nullish();
const bitwardenFile = z.object({
  encrypted: z.literal(false),
  folders: named,
  collections: named,
  items: z.array(z.unknown()),
});

function fromBitwarden(text: string): (Draft | undefined)[] | undefined {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return undefined;
  }
  const file = bitwardenFile.safeParse(json);
  if (!file.success) return undefined;
  const folders = new Map(
    [...(file.data.folders ?? []), ...(file.data.collections ?? [])].map((f) => [f.id, f.name]),
  );
  return file.data.items.map((raw): Draft | undefined => {
    const parsed = bitwardenItem.safeParse(raw);
    if (!parsed.success) return undefined;
    const item = parsed.data;
    const card = item.card ?? {};
    // Identities and SSH keys have no type of their own here: a note with named fields.
    const others = item.type === 4 ? item.identity : item.type === 5 ? item.sshKey : null;
    const login = item.login;
    // Bitwarden writes folders inside folders as "Work/Servers".
    const [folder, ...more] = [item.folderId, ...(item.collectionIds ?? [])].flatMap((id) => {
      const name = folders.get(id ?? '');
      return name === undefined ? [] : [name];
    });
    return {
      type: item.type === 1 ? 'login' : item.type === 3 ? 'card' : 'note',
      title: item.name ?? '',
      values:
        item.type === 3
          ? {
              holder: card['cardholderName'] ?? '',
              number: card['number'] ?? '',
              expires: [card['expMonth'], card['expYear']].filter(Boolean).join('/'),
              cvc: card['code'] ?? '',
            }
          : {
              username: login?.username ?? '',
              password: login?.password ?? '',
              totp: login?.totp ?? '',
            },
      custom: [
        ...Object.entries(others ?? {}).map(([label, value]) => ({
          label,
          value: value ?? '',
          secret: /key|ssn|passport|license/i.test(label),
        })),
        ...(item.fields ?? []).map((field) => ({
          label: field.name ?? '',
          value: field.value ?? '',
          secret: field.type === 1,
        })),
      ],
      urls: (login?.uris ?? []).map(({ uri }) => uri ?? ''),
      notes: item.notes ?? '',
      folder: folder?.split('/') ?? [],
      // An entry has one group. Further collections stay visible as tags.
      tags: more,
      oldPasswords: (item.passwordHistory ?? []).map(({ password, lastUsedDate }) => ({
        value: password ?? '',
        at: Date.parse(lastUsedDate ?? '') || 0,
      })),
    };
  });
}

// ------------------------------------------------------------------ KeePass XML

interface Node {
  name: string;
  text: string;
  children: Node[];
}
const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const unescape = (text: string) =>
  text.replace(/&(?:#(\d{1,7})|#x([\da-fA-F]{1,6})|(\w{1,8}));/g, (all, dec, hex, name) => {
    if (name !== undefined) return ENTITIES[String(name)] ?? all;
    const code = dec === undefined ? parseInt(String(hex), 16) : Number(dec);
    return code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });

/** Only what KeePass writes. No document types, so no entities of the file's own. */
function parseXml(text: string): Node | undefined {
  const root: Node = { name: '', text: '', children: [] };
  const open = [root];
  const token = /<\?[^>]*\?>|<!--[\s\S]*?-->|<(\/?)([\w.-]+)[^<>]*?(\/?)>|([^<]+)/gy;
  let at = 0;
  while (at < text.length) {
    token.lastIndex = at;
    const match = token.exec(text);
    const current = open.at(-1);
    if (match === null || current === undefined) return undefined;
    at = token.lastIndex;
    const [, closing, name, empty, plain] = match;
    if (plain !== undefined) current.text += unescape(plain);
    else if (name !== undefined && closing === '/') {
      if (open.length < 2 || current.name !== name) return undefined;
      open.pop();
    } else if (name !== undefined) {
      const node = { name, text: '', children: [] };
      current.children.push(node);
      if (empty !== '/') open.push(node);
      if (open.length > 100) return undefined;
    }
  }
  return open.length === 1 ? root.children[0] : undefined;
}

function fromKeePass(text: string, now: number): (Draft | undefined)[] | undefined {
  const file = parseXml(text);
  if (file?.name !== 'KeePassFile') return undefined;
  const child = (node: Node | undefined, name: string) =>
    node?.children.find((c) => c.name === name);
  const all = (node: Node | undefined, name: string) =>
    (node?.children ?? []).filter((c) => c.name === name);
  const meta = child(file, 'Meta');
  const bin = child(meta, 'RecycleBinUUID')?.text ?? '';
  const strings = (entry: Node) =>
    new Map(
      all(entry, 'String').map((s) => [child(s, 'Key')?.text ?? '', child(s, 'Value')?.text ?? '']),
    );
  const read = (entry: Node, folder: string[]): Draft => {
    const values = strings(entry);
    const known = ['Title', 'UserName', 'Password', 'URL', 'Notes', 'otp'];
    const password = values.get('Password') ?? '';
    const old = all(child(entry, 'History'), 'Entry').map((version) => ({
      value: strings(version).get('Password') ?? '',
      at: Date.parse(child(child(version, 'Times'), 'LastModificationTime')?.text ?? '') || now,
    }));
    const draft = {
      values: {
        username: values.get('UserName') ?? '',
        password,
        totp: values.get('otp') ?? values.get('TimeOtp-Secret-Base32') ?? '',
      },
      custom: [...values]
        .filter(([label]) => !known.includes(label) && label !== 'TimeOtp-Secret-Base32')
        .map(([label, value]) => ({ label, value, secret: true })),
      urls: [values.get('URL') ?? ''],
      notes: values.get('Notes') ?? '',
      folder,
      tags: (child(entry, 'Tags')?.text ?? '').split(/[;,]/),
      oldPasswords: old.filter(
        ({ value }, i) => value !== password && old.findIndex((o) => o.value === value) === i,
      ),
    };
    const type = draft.oldPasswords.length > 0 ? 'login' : typeOf(draft);
    return { ...draft, type, title: values.get('Title') ?? '' };
  };
  const drafts: Draft[] = [];
  const walk = (group: Node, folder: string[]) => {
    if (bin !== '' && child(group, 'UUID')?.text === bin) return;
    for (const entry of all(group, 'Entry')) drafts.push(read(entry, folder));
    for (const inner of all(group, 'Group'))
      walk(inner, [...folder, child(inner, 'Name')?.text ?? '']);
  };
  // The outermost group is the database itself.
  for (const group of all(child(file, 'Root'), 'Group')) walk(group, []);
  return drafts;
}

// ------------------------------------------------------------------ CSV tables

/** Follows RFC 4180. Undefined when a quote is never closed. */
export function parseCsv(text: string): string[][] | undefined {
  const head = text.slice(0, Math.max(0, text.search(/[\r\n]/)));
  const count = (sign: string) => head.split(sign).length;
  const separator = [',', ';', '\t'].reduce((best, s) => (count(s) > count(best) ? s : best));
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const sign = text.charAt(i);
    if (quoted) {
      if (sign !== '"') cell += sign;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (sign === '"' && cell === '') quoted = true;
    else if (sign === separator) {
      row.push(cell);
      cell = '';
    } else if (sign === '\n' || sign === '\r') {
      if (sign === '\r' && text[i + 1] === '\n') i++;
      rows.push([...row, cell]);
      row = [];
      cell = '';
    } else cell += sign;
  }
  if (quoted) return undefined;
  if (cell !== '' || row.length > 0) rows.push([...row, cell]);
  return rows.filter((cells) => cells.some((value) => value.trim() !== ''));
}

/** Column names of Bitwarden, 1Password, KeePass, KeePassXC and the browsers. */
const COLUMNS: Record<string, readonly string[]> = {
  title: ['title', 'name', 'account', 'titel'],
  username: ['username', 'login_username', 'login name', 'user name', 'login', 'benutzername'],
  password: ['password', 'login_password', 'passwort', 'kennwort'],
  url: ['url', 'urls', 'login_uri', 'web site', 'website', 'webseite'],
  notes: ['notes', 'note', 'comments', 'extra', 'notizen'],
  totp: ['totp', 'login_totp', 'otpauth', 'otp'],
  folder: ['folder', 'group', 'collections', 'grouping', 'gruppe', 'ordner'],
  tags: ['tags'],
  type: ['type'],
};
const IGNORED = new Set([
  'favorite',
  'archived',
  'reprompt',
  'archiveddate',
  'icon',
  'last modified',
  'created',
  'timecreated',
  'timelastused',
  'timepasswordchanged',
  'guid',
]);

function fromTable(text: string): (Draft | undefined)[] | undefined {
  const [header, ...rows] = parseCsv(text) ?? [];
  if (header === undefined) return undefined;
  const names = header.map((name) => name.trim().toLowerCase());
  const columns = new Map(
    Object.entries(COLUMNS).map(([key, known]) => [key, names.findIndex((n) => known.includes(n))]),
  );
  // Without a column for passwords this is not a table of logins.
  if ((columns.get('password') ?? -1) < 0) return undefined;
  const used = new Set(columns.values());
  const from1Password = names.includes('otpauth') && names.includes('archived');
  const fromKeePassXC = names.includes('group') && names.includes('last modified');
  const folderOf = (value: (key: string) => string): string[] => {
    // 1Password has no folders, and no vaults in this file. The first tag comes closest.
    if (from1Password)
      return (
        value('tags')
          .split(/[;,\n]/)[0]
          ?.split('/') ?? []
      );
    const [first = ''] = value('folder').split(names.includes('collections') ? ',' : '\n');
    // LastPass separates with a backslash.
    const path = first.split(names.includes('grouping') ? '\\' : '/');
    // KeePassXC starts every path with the name of the database.
    return fromKeePassXC ? path.slice(1) : path;
  };
  return rows.map((cells): Draft | undefined => {
    if (cells.length > header.length) return undefined;
    const value = (key: string) => cells[columns.get(key) ?? -1] ?? '';
    const isNote = ['note', 'securenote', 'secure note'].includes(value('type').toLowerCase());
    const draft = {
      values: {
        username: value('username'),
        password: value('password'),
        totp: value('totp'),
      },
      // Unknown columns are kept, and hidden to be on the safe side.
      custom: header.flatMap((label, i) =>
        used.has(i) || IGNORED.has(names[i] ?? '')
          ? []
          : [{ label: label.trim(), value: cells[i] ?? '', secret: true }],
      ),
      urls: value('url').split(/[\n,]\s*(?=https?:)/),
      notes: value('notes'),
      folder: folderOf(value),
      tags: value('tags').split(/[;,\n]/),
    };
    return { ...draft, type: isNote ? 'note' : typeOf(draft), title: value('title') };
  });
}

// ------------------------------------------------------------------ our own export file

const exported = <T extends z.ZodRawShape>(schema: number, vault: T) =>
  z.strictObject({
    schema: z.literal(schema),
    createdAt: z.int(),
    vaults: z
      .array(
        z.strictObject({
          name: z.string(),
          entries: z.array(storedContent).max(100_000),
          ...vault,
        }),
      )
      .max(10_000),
  });
export const EXPORT_SCHEMA = 2;
const exportContent = exported(EXPORT_SCHEMA, {
  /** Entries name their group with `groupId`. */
  groups: z
    .array(
      z.strictObject({
        id: z.string().min(1).max(64),
        name: groupContent.shape.name,
        parentId: groupContent.shape.parentId,
      }),
    )
    .max(10_000),
});
/** Files from before there were groups. */
const oldExportContent = exported(1, {});
export type ExportContent = z.infer<typeof exportContent>;

/** Reads the opened content of an export file. The groups pass the same repairs as in a vault. */
export function readExport(bytes: Uint8Array): ImportResult | undefined {
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return undefined;
  }
  const now = exportContent.safeParse(json);
  const old = now.success ? undefined : oldExportContent.safeParse(json);
  const vaults = now.success
    ? now.data.vaults
    : old?.data?.vaults.map((vault) => ({ ...vault, groups: [] }));
  if (vaults === undefined) return undefined;
  const result: ImportResult = { entries: [], groups: [], skipped: 0 };
  for (const vault of vaults) {
    const paths = new Map(arrangeGroups(vault.groups).map(({ id, path }) => [id, path]));
    result.groups.push(...paths.values());
    for (const content of vault.entries)
      result.entries.push({ content, path: paths.get(content.groupId ?? '') ?? [] });
  }
  return result;
}
