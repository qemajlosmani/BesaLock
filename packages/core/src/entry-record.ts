import {
  equalBytes,
  hash,
  recordHash,
  sign,
  u32,
  u64,
  u8,
  verify,
  type SigningSeed,
} from '@besalock/crypto';
import { activeUser, type CompanyState } from './company-log.ts';
import {
  idBytes,
  isZero,
  join,
  Reader,
  ZERO_HASH,
  type EntryId,
  type Signed,
  type UserId,
  type VaultId,
} from './records.ts';
import { mayWrite, type VaultState } from './vault-log.ts';

export interface EntryRecord {
  kind: 'content' | 'deleted';
  vaultId: VaultId;
  entryId: EntryId;
  version: number;
  epoch: number;
  authorId: UserId;
  logSeq: number;
  logHash: Uint8Array;
  prevHash: Uint8Array;
  /** Hash of box 05, zeros when deleted. */
  contentHash: Uint8Array;
}
export const ENTRY_RECORD_LENGTH = 166;

export function encodeEntryRecord(record: EntryRecord): Uint8Array {
  return join(
    u8(1),
    u8(record.kind === 'content' ? 1 : 2),
    idBytes(record.vaultId),
    idBytes(record.entryId),
    u64(record.version),
    u32(record.epoch),
    idBytes(record.authorId),
    u64(record.logSeq),
    record.logHash,
    record.prevHash,
    record.contentHash,
  );
}

export function decodeEntryRecord(bytes: Uint8Array): EntryRecord | undefined {
  const reader = new Reader(bytes);
  if (reader.u8() !== 1) return undefined;
  const kindNumber = reader.u8();
  const record: EntryRecord = {
    kind: kindNumber === 1 ? 'content' : 'deleted',
    vaultId: reader.id<VaultId>(),
    entryId: reader.id<EntryId>(),
    version: reader.u64(),
    epoch: reader.u32(),
    authorId: reader.id<UserId>(),
    logSeq: reader.u64(),
    logHash: reader.take(32),
    prevHash: reader.take(32),
    contentHash: reader.take(32),
  };
  if (!reader.finished() || kindNumber < 1 || kindNumber > 2 || record.version < 1)
    return undefined;
  if ((record.kind === 'deleted') !== isZero(record.contentHash)) return undefined;
  if ((record.version === 1) !== isZero(record.prevHash)) return undefined;
  return record;
}

/** Newest version of an entry that a client has accepted. Remembered for good. */
export interface EntryHead {
  version: number;
  hash: Uint8Array;
  deleted: boolean;
}
export type EntryCheck =
  | { ok: true; record: EntryRecord; hash: Uint8Array }
  | { ok: false; reason: 'tampered' | 'rolled_back' };

/**
 * Checks an entry record against the verified logs and the newest version seen before.
 * The rules are in docs/data-formats.md, "Entry record".
 */
export function checkEntryRecord(
  signed: Signed,
  expected: { entryId: EntryId; box: Uint8Array | null; head: EntryHead | undefined },
  vault: VaultState,
  company: CompanyState,
): EntryCheck {
  const tampered = { ok: false, reason: 'tampered' } as const;
  const rolledBack = { ok: false, reason: 'rolled_back' } as const;
  const record = decodeEntryRecord(signed.record);
  if (record?.entryId !== expected.entryId || record.vaultId !== vault.vaultId) return tampered;

  const { head } = expected;
  if (head !== undefined && record.version < head.version) return rolledBack;

  // Who wrote it, and were they allowed to at that moment?
  const step = vault.steps[record.logSeq - 1];
  if (step === undefined || !equalBytes(step.hash, record.logHash)) return tampered;
  if (step.epoch !== record.epoch) return tampered;
  if (!mayWrite(step.members.get(record.authorId))) return tampered;
  const author = activeUser(company, record.authorId, step.companySeq);
  if (author === undefined) return tampered;
  if (!verify('entry', author.signingKey, signed.record, signed.signature)) return tampered;

  // Is the content the one that was signed?
  if ((record.kind === 'deleted') !== (expected.box === null)) return tampered;
  if (expected.box !== null && !equalBytes(hash(expected.box), record.contentHash)) return tampered;

  const own = recordHash('entry', signed.record, signed.signature);
  // Written before a key change? Then it must be in the list signed at that change.
  if (record.epoch < vault.epoch) {
    const listed = vault.snapshots[record.epoch - 1]?.get(record.entryId);
    if (listed?.version !== record.version || !equalBytes(listed.hash, own)) return tampered;
  }

  if (head !== undefined) {
    if (record.version === head.version && !equalBytes(own, head.hash)) return tampered;
    if (record.version > head.version && head.deleted) return tampered;
    if (record.version === head.version + 1 && !equalBytes(record.prevHash, head.hash))
      return tampered;
  }
  return { ok: true, record, hash: own };
}

export function signEntryRecord(
  vault: VaultState,
  entryId: EntryId,
  head: EntryHead | undefined,
  author: { id: UserId; key: SigningSeed },
  box: Uint8Array | null,
): Signed {
  const record = encodeEntryRecord({
    kind: box === null ? 'deleted' : 'content',
    vaultId: vault.vaultId,
    entryId,
    version: (head?.version ?? 0) + 1,
    epoch: vault.epoch,
    authorId: author.id,
    logSeq: vault.seq,
    logHash: vault.steps.at(-1)?.hash ?? ZERO_HASH,
    prevHash: head?.hash ?? ZERO_HASH,
    contentHash: box === null ? ZERO_HASH : hash(box),
  });
  return { record, signature: sign('entry', author.key, record) };
}
