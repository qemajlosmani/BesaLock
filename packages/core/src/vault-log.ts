import {
  equalBytes,
  hash,
  lp,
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
  type CompanyId,
  type EntryId,
  type Signed,
  type UserId,
  type VaultId,
} from './records.ts';

export const VAULT_ACTIONS = { create: 1, add: 2, remove: 3, role: 4, newKey: 5 } as const;
export type VaultAction = keyof typeof VAULT_ACTIONS;
export type MemberRole = 'reader' | 'editor' | 'manager';
const ROLES: readonly (MemberRole | null)[] = [null, 'reader', 'editor', 'manager'];

export interface VaultRecord {
  vaultId: VaultId;
  companyId: CompanyId;
  seq: number;
  prevHash: Uint8Array;
  action: VaultAction;
  /** Zeros (`null`) only for a new vault key. */
  subjectId: UserId | null;
  role: MemberRole | null;
  epoch: number;
  wrapsHash: Uint8Array;
  snapshotHash: Uint8Array;
  companySeq: number;
  companyHash: Uint8Array;
  actorId: UserId;
  time: number;
}

/** Vault keys wrapped for people, keyed by recipient. */
export type Wraps = ReadonlyMap<UserId, Uint8Array>;
/** Newest version of every entry at a key change, deletions included. */
export type Snapshot = ReadonlyMap<EntryId, { version: number; hash: Uint8Array }>;

export interface VaultStep {
  hash: Uint8Array;
  epoch: number;
  companySeq: number;
  members: ReadonlyMap<UserId, MemberRole>;
}

/** Verified state after a number of records. Never changed in place. */
export interface VaultState {
  vaultId: VaultId;
  companyId: CompanyId;
  seq: number;
  epoch: number;
  members: ReadonlyMap<UserId, MemberRole>;
  /** State after each record, `steps[seq - 1]`. */
  steps: readonly VaultStep[];
  /** `snapshots[epoch - 2]` holds what the vault contained when `epoch` began. */
  snapshots: readonly Snapshot[];
}

export interface SignedVaultRecord extends Signed {
  wraps: Wraps;
  /** Sent with every record that starts a new epoch. */
  snapshot: Snapshot | null;
}

const byId = <T>(map: ReadonlyMap<string, T>) =>
  [...map]
    .map(([id, value]) => ({ id: idBytes(id), value }))
    .sort((a, b) => {
      const at = a.id.findIndex((byte, i) => byte !== b.id[i]);
      return at < 0 ? 0 : (a.id[at] ?? 0) - (b.id[at] ?? 0);
    });

export function wrapsHash(wraps: Wraps): Uint8Array {
  if (wraps.size === 0) return ZERO_HASH;
  return hash(join(...byId(wraps).flatMap(({ id, value }) => [id, lp(value)])));
}

export function snapshotHash(snapshot: Snapshot | null): Uint8Array {
  if (snapshot === null) return ZERO_HASH;
  return hash(
    join(...byId(snapshot).flatMap(({ id, value }) => [id, u64(value.version), value.hash])),
  );
}

export function encodeVaultRecord(record: VaultRecord): Uint8Array {
  return join(
    u8(1),
    idBytes(record.vaultId),
    idBytes(record.companyId),
    u64(record.seq),
    record.prevHash,
    u8(VAULT_ACTIONS[record.action]),
    record.subjectId === null ? new Uint8Array(16) : idBytes(record.subjectId),
    u8(ROLES.indexOf(record.role)),
    u32(record.epoch),
    record.wrapsHash,
    record.snapshotHash,
    u64(record.companySeq),
    record.companyHash,
    idBytes(record.actorId),
    u64(record.time),
  );
}

export function decodeVaultRecord(bytes: Uint8Array): VaultRecord | undefined {
  const reader = new Reader(bytes);
  if (reader.u8() !== 1) return undefined;
  const vaultId = reader.id<VaultId>();
  const companyId = reader.id<CompanyId>();
  const seq = reader.u64();
  const prevHash = reader.take(32);
  const actionNumber = reader.u8();
  const subject = reader.id<UserId>();
  const role = ROLES[reader.u8()];
  const epoch = reader.u32();
  const wraps = reader.take(32);
  const snapshot = reader.take(32);
  const companySeq = reader.u64();
  const companyHash = reader.take(32);
  const actorId = reader.id<UserId>();
  const time = reader.u64();
  if (!reader.finished()) return undefined;
  const action = (Object.keys(VAULT_ACTIONS) as VaultAction[]).find(
    (name) => VAULT_ACTIONS[name] === actionNumber,
  );
  if (action === undefined || role === undefined) return undefined;
  return {
    vaultId,
    companyId,
    seq,
    prevHash,
    action,
    subjectId: isZero(idBytes(subject)) ? null : subject,
    role,
    epoch,
    wrapsHash: wraps,
    snapshotHash: snapshot,
    companySeq,
    companyHash,
    actorId,
    time,
  };
}

export const mayWrite = (role: MemberRole | undefined): boolean =>
  role === 'editor' || role === 'manager';

/**
 * True when a change takes rights away that old log positions would still prove. Such a change
 * needs a new vault key and a snapshot.
 */
export function startsEpoch(
  action: VaultAction,
  before: MemberRole | undefined,
  after: MemberRole | null,
): boolean {
  if (action === 'remove' || action === 'newKey') return true;
  return action === 'role' && mayWrite(before) && !mayWrite(after ?? undefined);
}

/** What a change would leave behind. Shared by the author and by everyone who checks. */
export function planVaultChange(
  state: VaultState,
  action: Exclude<VaultAction, 'create'>,
  subjectId: UserId | null,
  role: MemberRole | null,
): { members: Map<UserId, MemberRole>; epoch: number; recipients: UserId[] } | undefined {
  const members = new Map(state.members);
  const before = subjectId === null ? undefined : members.get(subjectId);
  if ((action === 'newKey') !== (subjectId === null)) return undefined;
  if ((action === 'add' || action === 'role') !== (role !== null)) return undefined;
  if (subjectId !== null) {
    if ((action === 'add') !== (before === undefined)) return undefined;
    if (role === null) members.delete(subjectId);
    else members.set(subjectId, role);
  }
  if (![...members.values()].includes('manager')) return undefined;
  const newEpoch = startsEpoch(action, before, role);
  return {
    members,
    epoch: state.epoch + (newEpoch ? 1 : 0),
    recipients: newEpoch
      ? [...members.keys()]
      : action === 'add' && subjectId !== null
        ? [subjectId]
        : [],
  };
}

/**
 * Checks one record against the vault so far and the verified company log. Returns the state
 * after it, or undefined when any rule in docs/data-formats.md, "Vault log", is broken.
 */
export function applyVaultRecord(
  state: VaultState | null,
  signed: SignedVaultRecord,
  vaultId: VaultId,
  company: CompanyState,
): VaultState | undefined {
  const record = decodeVaultRecord(signed.record);
  if (record?.vaultId !== vaultId || record.companyId !== company.companyId) return undefined;
  const last = state?.steps.at(-1);
  if (record.seq !== (state?.seq ?? 0) + 1) return undefined;
  if (!equalBytes(record.prevHash, last?.hash ?? ZERO_HASH)) return undefined;
  if ((record.action === 'create') !== (state === null)) return undefined;

  // The author must have seen at least as much of the company log as the author before.
  const companyHash = company.hashes[record.companySeq - 1];
  if (companyHash === undefined || !equalBytes(record.companyHash, companyHash)) return undefined;
  if (record.companySeq < (last?.companySeq ?? 1)) return undefined;

  const actor = activeUser(company, record.actorId, record.companySeq);
  if (actor === undefined) return undefined;
  if (!verify('vaultLog', actor.signingKey, signed.record, signed.signature)) return undefined;

  let plan: ReturnType<typeof planVaultChange>;
  if (record.action === 'create') {
    if (record.subjectId !== record.actorId || record.role !== 'manager') return undefined;
    plan = {
      members: new Map([[record.actorId, 'manager']]),
      epoch: 1,
      recipients: [record.actorId],
    };
  } else if (state !== null) {
    if (state.members.get(record.actorId) !== 'manager') return undefined;
    plan = planVaultChange(state, record.action, record.subjectId, record.role);
  }
  if (plan === undefined || record.epoch !== plan.epoch) return undefined;
  // Removing someone who was already revoked must stay possible. Everything else needs an active user.
  if (
    record.subjectId !== null &&
    record.action !== 'remove' &&
    activeUser(company, record.subjectId, record.companySeq) === undefined
  )
    return undefined;

  const { recipients } = plan;
  if (signed.wraps.size !== recipients.length) return undefined;
  if (!recipients.every((id) => signed.wraps.has(id))) return undefined;
  if (!equalBytes(record.wrapsHash, wrapsHash(signed.wraps))) return undefined;
  const newEpoch = state !== null && plan.epoch !== state.epoch;
  if (newEpoch !== (signed.snapshot !== null)) return undefined;
  if (!equalBytes(record.snapshotHash, snapshotHash(signed.snapshot))) return undefined;

  const step: VaultStep = {
    hash: recordHash('vaultLog', signed.record, signed.signature),
    epoch: plan.epoch,
    companySeq: record.companySeq,
    members: plan.members,
  };
  return {
    vaultId,
    companyId: company.companyId,
    seq: record.seq,
    epoch: plan.epoch,
    members: plan.members,
    steps: [...(state?.steps ?? []), step],
    snapshots: [
      ...(state?.snapshots ?? []),
      ...(signed.snapshot === null ? [] : [signed.snapshot]),
    ],
  };
}

export interface VaultAuthor {
  id: UserId;
  key: SigningSeed;
  time: number;
}

export function signVaultRecord(
  state: VaultState | null,
  vaultId: VaultId,
  company: CompanyState,
  author: VaultAuthor,
  change: Pick<VaultRecord, 'action' | 'subjectId' | 'role' | 'epoch'>,
  wraps: Wraps,
  snapshot: Snapshot | null,
): SignedVaultRecord {
  const record = encodeVaultRecord({
    ...change,
    vaultId,
    companyId: company.companyId,
    seq: (state?.seq ?? 0) + 1,
    prevHash: state?.steps.at(-1)?.hash ?? ZERO_HASH,
    wrapsHash: wrapsHash(wraps),
    snapshotHash: snapshotHash(snapshot),
    companySeq: company.seq,
    companyHash: company.hashes.at(-1) ?? ZERO_HASH,
    actorId: author.id,
    time: author.time,
  });
  return { record, signature: sign('vaultLog', author.key, record), wraps, snapshot };
}
