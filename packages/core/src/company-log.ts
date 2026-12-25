import {
  equalBytes,
  lp,
  recordHash,
  SHARING_KEY_LENGTH,
  sign,
  u64,
  u8,
  utf8ToBytes,
  verify,
  type RootSeed,
} from '@besalock/crypto';
import {
  idBytes,
  isZero,
  join,
  Reader,
  ZERO_HASH,
  type CompanyId,
  type Signed,
  type UserId,
} from './records.ts';

export const COMPANY_ACTIONS = {
  found: 1,
  add: 2,
  revoke: 3,
  role: 4,
  rootKey: 5,
  name: 6,
} as const;
export type CompanyAction = keyof typeof COMPANY_ACTIONS;
export type CompanyRole = 'member' | 'owner';
const ROLE_NUMBERS = { member: 1, owner: 2 } as const;

export interface CompanyRecord {
  companyId: CompanyId;
  seq: number;
  prevHash: Uint8Array;
  action: CompanyAction;
  /** Zeros (`null`) only for a new root key and a new name. */
  userId: UserId | null;
  role: CompanyRole | null;
  signingKey: Uint8Array | null;
  sharingKey: Uint8Array | null;
  newRootKey: Uint8Array | null;
  time: number;
  /** For the action `name`: the name of the company. */
  email: string;
}

export interface CompanyUser {
  id: UserId;
  email: string;
  role: CompanyRole;
  signingKey: Uint8Array;
  sharingKey: Uint8Array;
  /** Position at which the user was added. */
  addedAt: number;
  /** Position at which the user was revoked. */
  revokedAt: number | null;
}

/** Verified state after a number of records. Never changed in place. */
export interface CompanyState {
  companyId: CompanyId;
  seq: number;
  rootKey: Uint8Array;
  /** Empty until an owner has chosen one. */
  name: string;
  users: ReadonlyMap<UserId, CompanyUser>;
  /** Hash of every record, `hashes[seq - 1]`. */
  hashes: readonly Uint8Array[];
}

const orZeros = (bytes: Uint8Array | null, length: number) => bytes ?? new Uint8Array(length);

export function encodeCompanyRecord(record: CompanyRecord): Uint8Array {
  return join(
    u8(1),
    idBytes(record.companyId),
    u64(record.seq),
    record.prevHash,
    u8(COMPANY_ACTIONS[record.action]),
    record.userId === null ? new Uint8Array(16) : idBytes(record.userId),
    u8(record.role === null ? 0 : ROLE_NUMBERS[record.role]),
    orZeros(record.signingKey, 32),
    orZeros(record.sharingKey, SHARING_KEY_LENGTH),
    orZeros(record.newRootKey, 32),
    u64(record.time),
    lp(utf8ToBytes(record.email)),
  );
}

export function decodeCompanyRecord(bytes: Uint8Array): CompanyRecord | undefined {
  const reader = new Reader(bytes);
  if (reader.u8() !== 1) return undefined;
  const companyId = reader.id<CompanyId>();
  const seq = reader.u64();
  const prevHash = reader.take(32);
  const actionNumber = reader.u8();
  const user = reader.id<UserId>();
  const roleNumber = reader.u8();
  const signingKey = reader.take(32);
  const sharingKey = reader.take(SHARING_KEY_LENGTH);
  const newRootKey = reader.take(32);
  const time = reader.u64();
  const emailBytes = reader.lp(1000);
  if (!reader.finished()) return undefined;
  const action = (Object.keys(COMPANY_ACTIONS) as CompanyAction[]).find(
    (name) => COMPANY_ACTIONS[name] === actionNumber,
  );
  if (action === undefined || roleNumber > 2) return undefined;
  let email: string;
  try {
    email = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(emailBytes);
  } catch {
    return undefined;
  }
  const orNull = (value: Uint8Array) => (isZero(value) ? null : value);
  return {
    companyId,
    seq,
    prevHash,
    action,
    userId: isZero(idBytes(user)) ? null : user,
    role: roleNumber === 0 ? null : roleNumber === 1 ? 'member' : 'owner',
    signingKey: orNull(signingKey),
    sharingKey: orNull(sharingKey),
    newRootKey: orNull(newRootKey),
    time,
    email,
  };
}

export function signCompanyRecord(record: CompanyRecord, rootKey: RootSeed): Signed {
  const bytes = encodeCompanyRecord(record);
  return { record: bytes, signature: sign('companyLog', rootKey, bytes) };
}

const NAME_LENGTH = 100;
// Control characters could break a line or turn the reading direction around.
const UNSEEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
const nameAccepted = (name: string) =>
  name !== '' && name === name.trim() && name.length <= NAME_LENGTH && !UNSEEN.test(name);

/** What a person typed, as a name that is accepted. Empty if nothing is left of it. */
export const cleanCompanyName = (typed: string): string =>
  typed
    .replace(new RegExp(UNSEEN, 'gu'), ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, NAME_LENGTH)
    // The cut may have gone through a character that takes two places.
    .replace(/[\uD800-\uDBFF]$/, '')
    .trim();

/** A user who belongs to the company at a log position (default: now). */
export function activeUser(
  state: CompanyState,
  id: UserId,
  at: number = state.seq,
): CompanyUser | undefined {
  const user = state.users.get(id);
  if (user === undefined || user.addedAt > at) return undefined;
  return user.revokedAt !== null && user.revokedAt <= at ? undefined : user;
}

const activeOwners = (state: CompanyState) =>
  [...state.users.values()].filter((u) => u.role === 'owner' && u.revokedAt === null);

/**
 * Checks one record against everything before it and returns the state after it, or undefined
 * when any rule in docs/data-formats.md, "Company log", is broken.
 */
export function applyCompanyRecord(
  state: CompanyState | null,
  signed: Signed,
  companyId: CompanyId,
): CompanyState | undefined {
  const record = decodeCompanyRecord(signed.record);
  if (record?.companyId !== companyId) return undefined;
  const previousHash = state?.hashes.at(-1) ?? ZERO_HASH;
  if (record.seq !== (state?.seq ?? 0) + 1) return undefined;
  if (!equalBytes(record.prevHash, previousHash)) return undefined;
  if ((record.action === 'found') !== (state === null)) return undefined;

  // The first record is signed by the root key it introduces, all others by the current one.
  const signer = state?.rootKey ?? record.newRootKey;
  if (signer === null || !verify('companyLog', signer, signed.record, signed.signature))
    return undefined;

  const users = new Map(state?.users);
  const user = record.userId === null ? undefined : users.get(record.userId);
  const { userId, role, signingKey, sharingKey, newRootKey } = record;
  const introducesUser = record.action === 'found' || record.action === 'add';
  if (introducesUser !== (signingKey !== null)) return undefined;
  if (introducesUser !== (sharingKey !== null)) return undefined;
  if ((record.action === 'found' || record.action === 'rootKey') !== (newRootKey !== null))
    return undefined;
  const aboutCompany = record.action === 'rootKey' || record.action === 'name';
  if (aboutCompany !== (userId === null)) return undefined;
  if ((introducesUser || record.action === 'role') !== (role !== null)) return undefined;

  if (record.action === 'name' && !nameAccepted(record.email)) return undefined;

  if (introducesUser) {
    if (userId === null || role === null || signingKey === null || sharingKey === null)
      return undefined;
    // An ID is used once: a revoked user never comes back under it.
    if (user !== undefined || (record.action === 'found' && role !== 'owner')) return undefined;
    users.set(userId, {
      id: userId,
      email: record.email,
      role,
      signingKey,
      sharingKey,
      addedAt: record.seq,
      revokedAt: null,
    });
  } else if (!aboutCompany) {
    if (user === undefined || user.revokedAt !== null) return undefined;
    if (record.action === 'revoke') users.set(user.id, { ...user, revokedAt: record.seq });
    else if (role !== null) users.set(user.id, { ...user, role });
  }

  const next: CompanyState = {
    companyId,
    seq: record.seq,
    rootKey: newRootKey ?? signer,
    name: record.action === 'name' ? record.email : (state?.name ?? ''),
    users,
    hashes: [...(state?.hashes ?? []), recordHash('companyLog', signed.record, signed.signature)],
  };
  return activeOwners(next).length === 0 ? undefined : next;
}

/** The next record, filled in from the current state. */
export function nextCompanyRecord(
  state: CompanyState,
  change: Pick<CompanyRecord, 'action' | 'time'> & Partial<CompanyRecord>,
): CompanyRecord {
  return {
    userId: null,
    role: null,
    signingKey: null,
    sharingKey: null,
    newRootKey: null,
    email: '',
    ...change,
    companyId: state.companyId,
    seq: state.seq + 1,
    prevHash: state.hashes.at(-1) ?? ZERO_HASH,
  };
}
