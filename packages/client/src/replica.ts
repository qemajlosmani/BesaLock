import {
  activeUser,
  applyCompanyRecord,
  applyVaultRecord,
  checkEntryRecord,
  companyPin,
  CONTENT_SCHEMA,
  decodeCompanyRecord,
  decodeVaultRecord,
  entryContent,
  favouritesContent,
  groupContent,
  idBytes,
  storedContent,
  type ApiEntry,
  type ApiSigned,
  type ApiVaultRecord,
  type CompanyId,
  type CompanyState,
  type EntryHead,
  type EntryId,
  type ItemContent,
  type SignedVaultRecord,
  type SyncResponse,
  type UserId,
  type VaultId,
  type VaultState,
} from '@besalock/core';
import {
  equalBytes,
  fromBase64Url,
  openEntry,
  openVaultInfo,
  recordHash,
  toBase64Url,
  unwrapEntryKey,
  unwrapVaultKey,
  type EntryKey,
  type UserPublicKeys,
  type UserSecrets,
  type VaultKey,
} from '@besalock/crypto';
import * as z from 'zod';
import type { FailReason, WarningView } from './contract.ts';
import type { SavedCache } from './storage.ts';

/**
 * The client's own copy of what the server holds. Nothing gets in without passing every check
 * in docs/data-formats.md, and nothing known disappears because a server left it out.
 */
export interface EntryCopy {
  api: ApiEntry;
  head: EntryHead;
  /** Null when deleted. Also a group or a list of favourites, see groups.ts in the core. */
  content: ItemContent | null;
  /** False when a newer client wrote it, so that saving would lose something. */
  understood: boolean;
}
export interface VaultCopy {
  state: VaultState;
  log: ApiVaultRecord[];
  keys: ReadonlyMap<number, VaultKey>;
  info: { epoch: number; box: string };
  name: string;
  entries: ReadonlyMap<EntryId, EntryCopy>;
}
/** What must not be older when a vault comes back after a removal. */
interface Seen {
  seq: number;
  hash: Uint8Array;
  heads: ReadonlyMap<EntryId, EntryHead>;
}
export interface Replica {
  cursor: number;
  companyLog: ApiSigned[];
  company: CompanyState | null;
  rootWrap: string | null;
  vaults: ReadonlyMap<VaultId, VaultCopy>;
  ended: ReadonlyMap<VaultId, Seen>;
}
export const EMPTY_REPLICA: Replica = {
  cursor: 0,
  companyLog: [],
  company: null,
  rootWrap: null,
  vaults: new Map(),
  ended: new Map(),
};

/** Who is reading, and which company they belong to. */
export interface Reader {
  id: UserId;
  companyId: CompanyId;
  pin: Uint8Array;
  secrets: UserSecrets;
  publicKeys: UserPublicKeys;
}

class Refused extends Error {
  readonly reason: FailReason;
  constructor(reason: FailReason) {
    super(reason);
    this.reason = reason;
  }
}
const bytes = (text: string): Uint8Array => {
  const value = fromBase64Url(text);
  if (value === undefined) throw new Refused('invalid_answer');
  return value;
};
const signedBytes = (signed: ApiSigned) => ({
  record: bytes(signed.record),
  signature: bytes(signed.signature),
});

function vaultRecordBytes(api: ApiVaultRecord): SignedVaultRecord {
  const snapshot =
    api.snapshot &&
    new Map(
      api.snapshot.map((s) => [s.entryId as EntryId, { version: s.version, hash: bytes(s.hash) }]),
    );
  // A list with the same ID twice would not be the list that was signed.
  const wraps = new Map(api.wraps.map((w) => [w.recipientId as UserId, bytes(w.wrapped)]));
  if (wraps.size !== api.wraps.length || snapshot?.size !== api.snapshot?.length)
    throw new Refused('log_invalid');
  return { ...signedBytes(api), wraps, snapshot };
}

/**
 * Adds new records to the company log. Records the client already has must be identical,
 * otherwise the server tells two different stories.
 */
export function extendCompany(
  company: CompanyState | null,
  log: readonly ApiSigned[],
  companyId: CompanyId,
  pin: Uint8Array | null,
): { company: CompanyState | null; added: ApiSigned[] } | FailReason {
  const added: ApiSigned[] = [];
  let state = company;
  for (const api of log) {
    const signed = signedBytes(api);
    const seq = decodeCompanyRecord(signed.record)?.seq ?? 0;
    const known = state?.hashes[seq - 1];
    if (known !== undefined) {
      if (!equalBytes(known, recordHash('companyLog', signed.record, signed.signature)))
        return 'log_invalid';
      continue;
    }
    const next = applyCompanyRecord(state, signed, companyId);
    if (next === undefined) return 'log_invalid';
    if (state === null && pin !== null && !equalBytes(companyPin(next.rootKey), pin))
      return 'tampered';
    state = next;
    added.push(api);
  }
  return { company: state, added };
}

const vaultName = z.object({ schema: z.int(), name: z.string().max(1000) });
const anySchema = z.object({ schema: z.int().min(1) });
const anyItem = z.union([storedContent, groupContent, favouritesContent]);
const parseJson = (data: Uint8Array): unknown => {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data));
  } catch {
    return undefined;
  }
};

function readContent(data: Uint8Array): Pick<EntryCopy, 'content' | 'understood'> | undefined {
  const json = parseJson(data);
  const exact = anyItem.safeParse(json);
  if (exact.success) return { content: exact.data, understood: true };
  const newer = anySchema.safeParse(json);
  if (!newer.success || newer.data.schema <= CONTENT_SCHEMA) return undefined;
  // Written by a newer client. Show what we recognise, never save it.
  const shape = entryContent.shape;
  const parts = z
    .object({
      type: shape.type.catch('note'),
      title: shape.title.catch('?'),
      fields: shape.fields.catch([]),
      urls: shape.urls.catch([]),
      notes: shape.notes.catch(''),
      tags: shape.tags.catch([]),
      history: shape.history.catch([]),
      groupId: shape.groupId.catch(null),
    })
    .parse(json);
  return { content: { schema: CONTENT_SCHEMA, ...parts }, understood: false };
}

export function entryKeyOf(vault: VaultCopy, entry: ApiEntry): EntryKey | undefined {
  const key = vault.keys.get(entry.keyEpoch);
  if (key === undefined || entry.wrappedKey === null) return undefined;
  const ref = {
    vaultId: idBytes(vault.state.vaultId),
    entryId: idBytes(entry.entryId),
    version: entry.version,
  };
  return unwrapEntryKey(key, ref, entry.keyEpoch, bytes(entry.wrappedKey));
}

/** Checks and opens one entry. Also used for the client's own writes. */
export function readEntry(
  vault: VaultCopy,
  company: CompanyState,
  api: ApiEntry,
  head: EntryHead | undefined,
): EntryCopy | FailReason {
  const entryId = api.entryId as EntryId;
  const box = api.content === null ? null : bytes(api.content);
  const checked = checkEntryRecord(signedBytes(api), { entryId, box, head }, vault.state, company);
  if (!checked.ok) return checked.reason;
  const { version } = checked.record;
  if (version !== api.version) return 'tampered';
  const next = { version, hash: checked.hash, deleted: box === null };
  if (box === null) return { api, head: next, content: null, understood: true };
  const key = entryKeyOf(vault, api);
  const ref = { vaultId: idBytes(vault.state.vaultId), entryId: idBytes(entryId), version };
  const plain = key && openEntry(key, ref, box);
  const content = plain && readContent(plain);
  return content === undefined ? 'tampered' : { api, head: next, ...content };
}

type Incoming = SyncResponse['vaults'][number];

function extendVault(
  state: VaultState | null,
  log: readonly ApiVaultRecord[],
  vaultId: VaultId,
  company: CompanyState,
): { state: VaultState; added: ApiVaultRecord[] } {
  const added: ApiVaultRecord[] = [];
  let current = state;
  for (const api of log) {
    const signed = vaultRecordBytes(api);
    const seq = decodeVaultRecord(signed.record)?.seq ?? 0;
    const known = current?.steps[seq - 1];
    if (known !== undefined) {
      if (!equalBytes(known.hash, recordHash('vaultLog', signed.record, signed.signature)))
        throw new Refused('log_invalid');
      continue;
    }
    const next = applyVaultRecord(current, signed, vaultId, company);
    if (next === undefined) throw new Refused('log_invalid');
    current = next;
    added.push(api);
  }
  if (current === null) throw new Refused('log_invalid');
  return { state: current, added };
}

function applyVault(
  old: VaultCopy | undefined,
  seen: Seen | undefined,
  incoming: Incoming,
  company: CompanyState,
  reader: Reader,
  warn: (reason: FailReason, entryId?: string) => void,
): VaultCopy {
  const vaultId = incoming.vaultId as VaultId;
  const { state, added } = extendVault(old?.state ?? null, incoming.log, vaultId, company);
  if (seen !== undefined) {
    const step = state.steps[seen.seq - 1];
    if (step === undefined) throw new Refused('rolled_back');
    if (!equalBytes(step.hash, seen.hash)) throw new Refused('log_invalid');
  }
  if (!state.members.has(reader.id)) throw new Refused('log_invalid');

  const keys = new Map(old?.keys);
  for (const api of added) {
    const own = api.wraps.find((wrap) => wrap.recipientId === reader.id);
    const epoch = decodeVaultRecord(bytes(api.record))?.epoch;
    if (own === undefined || epoch === undefined) continue;
    const ref = { vaultId: idBytes(vaultId), epoch, recipientId: idBytes(reader.id) };
    const key = unwrapVaultKey(reader.secrets.sharing, ref, bytes(own.wrapped));
    if (key === undefined) throw new Refused('tampered');
    keys.set(epoch, key);
  }
  const currentKey = keys.get(state.epoch);
  if (currentKey === undefined || incoming.info.epoch !== state.epoch)
    throw new Refused('tampered');
  let name = old?.name ?? '';
  if (old?.info.box !== incoming.info.box) {
    const box = bytes(incoming.info.box);
    const info = openVaultInfo(currentKey, idBytes(vaultId), state.epoch, box);
    const parsed = vaultName.safeParse(info && parseJson(info));
    if (!parsed.success) throw new Refused('tampered');
    name = parsed.data.name;
  }

  const entries = new Map(old?.entries);
  const vault: VaultCopy = {
    state,
    keys,
    name,
    entries,
    info: incoming.info,
    log: [...(old?.log ?? []), ...added],
  };
  const refused = new Set<string>();
  for (const api of incoming.entries) {
    const entryId = api.entryId as EntryId;
    const head = entries.get(entryId)?.head ?? seen?.heads.get(entryId);
    const entry = readEntry(vault, company, api, head);
    if (typeof entry === 'string') {
      refused.add(entryId);
      warn(entry, entryId);
    } else entries.set(entryId, entry);
  }

  // The server names every entry it has. What we know must be there, and not older.
  const heads = new Map<EntryId, EntryHead>(seen?.heads);
  for (const [id, entry] of entries) heads.set(id, entry.head);
  for (const [id, head] of heads) {
    const version = incoming.versions[id];
    if (version === undefined) warn('entry_missing', id);
    else if (version < head.version) warn('rolled_back', id);
  }
  for (const [id, version] of Object.entries(incoming.versions)) {
    const known = entries.get(id as EntryId)?.head.version ?? 0;
    if (version > known && !refused.has(id)) warn('entry_missing', id);
  }
  return vault;
}

export interface Applied {
  replica: Replica;
  warnings: WarningView[];
}

/**
 * Takes in an answer of the server. Whatever fails a check is left out, the old copy stays and
 * the reason is returned. Then the cursor does not move, so that the next sync asks again.
 */
export function applySync(old: Replica, answer: SyncResponse, reader: Reader): Applied {
  const refuse = (code: FailReason): Applied => ({ replica: old, warnings: [{ code }] });
  if (answer.cursor < old.cursor) return refuse('rolled_back');
  const warnings: WarningView[] = [];

  let extended: ReturnType<typeof extendCompany>;
  try {
    extended = extendCompany(old.company, answer.companyLog, reader.companyId, reader.pin);
  } catch {
    return refuse('invalid_answer');
  }
  if (typeof extended === 'string') return refuse(extended);
  const { company } = extended;
  if (company === null) return refuse('log_invalid');
  const own = company.users.get(reader.id);
  if (
    own !== undefined &&
    !(
      equalBytes(own.signingKey, reader.publicKeys.signing) &&
      equalBytes(own.sharingKey, reader.publicKeys.sharing)
    )
  )
    return refuse('tampered');

  const vaults = new Map(old.vaults);
  const ended = new Map(old.ended);
  const attempt = (vaultId: string, work: () => void) => {
    try {
      work();
    } catch (error) {
      warnings.push({ code: error instanceof Refused ? error.reason : 'invalid_answer', vaultId });
    }
  };
  for (const { vaultId, log } of answer.ended)
    attempt(vaultId, () => {
      const id = vaultId as VaultId;
      const vault = vaults.get(id);
      if (vault === undefined) return;
      const { state } = extendVault(vault.state, log, id, company);
      if (state.members.has(reader.id)) throw new Refused('log_invalid');
      vaults.delete(id);
      ended.set(id, seenOf({ ...vault, state }));
    });
  const known = new Set(vaults.keys());
  for (const incoming of answer.vaults) {
    const { vaultId } = incoming;
    const id = vaultId as VaultId;
    known.delete(id);
    attempt(vaultId, () => {
      const warn = (code: FailReason, entryId?: string) =>
        warnings.push(entryId === undefined ? { code, vaultId } : { code, vaultId, entryId });
      vaults.set(id, applyVault(vaults.get(id), ended.get(id), incoming, company, reader, warn));
      ended.delete(id);
    });
  }
  // A vault may only disappear together with the signed record that removed us.
  for (const vaultId of known) warnings.push({ code: 'entry_missing', vaultId });

  return {
    replica: {
      cursor: warnings.length === 0 ? answer.cursor : old.cursor,
      companyLog: [...old.companyLog, ...extended.added],
      company,
      rootWrap: answer.rootWrap,
      vaults,
      ended,
    },
    warnings,
  };
}

function seenOf(vault: VaultCopy): Seen {
  return {
    seq: vault.state.seq,
    hash: vault.state.steps.at(-1)?.hash ?? new Uint8Array(),
    heads: new Map([...vault.entries].map(([id, entry]) => [id, entry.head])),
  };
}

export const isActive = (replica: Replica, id: UserId): boolean =>
  replica.company !== null && activeUser(replica.company, id) !== undefined;

/** Only sealed boxes, signed records and the newest positions. */
export function saveReplica(replica: Replica): SavedCache {
  return {
    cursor: replica.cursor,
    companyLog: replica.companyLog,
    rootWrap: replica.rootWrap,
    vaults: [...replica.vaults].map(([vaultId, vault]) => ({
      vaultId,
      info: vault.info,
      log: vault.log,
      entries: [...vault.entries.values()].map((entry) => entry.api),
    })),
    ended: [...replica.ended].map(([vaultId, seen]) => ({
      vaultId,
      seq: seen.seq,
      hash: toBase64Url(seen.hash),
      heads: [...seen.heads].map(([id, h]) => [id, [h.version, toBase64Url(h.hash), h.deleted]]),
    })),
  };
}

/** Reads the saved copy through the same checks as an answer of the server. */
export function loadReplica(cache: SavedCache, reader: Reader): Applied {
  if (cache.companyLog.length === 0) return { replica: EMPTY_REPLICA, warnings: [] };
  const ended = new Map(
    cache.ended.map(({ vaultId, seq, hash, heads }) => [
      vaultId as VaultId,
      {
        seq,
        hash: bytes(hash),
        heads: new Map(
          heads.map(([id, [version, headHash, deleted]]) => [
            id as EntryId,
            { version, hash: bytes(headHash), deleted },
          ]),
        ),
      },
    ]),
  );
  const answer: SyncResponse = {
    cursor: cache.cursor,
    active: true,
    companyLog: cache.companyLog,
    rootWrap: cache.rootWrap,
    vaults: cache.vaults.map((vault) => ({
      ...vault,
      versions: Object.fromEntries(vault.entries.map((entry) => [entry.entryId, entry.version])),
    })),
    ended: [],
  };
  return applySync({ ...EMPTY_REPLICA, ended }, answer, reader);
}
