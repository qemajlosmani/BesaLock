import {
  applyVaultRecord,
  checkEntryRecord,
  decodeEntryRecord,
  decodeVaultRecord,
  mayWrite,
  type ApiEntry,
  type ApiSigned,
  type ApiVaultRecord,
  type ApiVaultSetup,
  type AppendVaultRequest,
  type CompanyState,
  type EntryId,
  type MemberRole,
  type PutEntryRequest,
  type UserId,
  type VaultId,
  type VaultState,
} from '@besalock/core';
import { equalBytes } from '@besalock/crypto';
import { buffer, readVaultRecord, text, type Caller, type Context } from '../context.ts';
import type { EntryRow } from '../db/database.ts';
import { Refusal } from '../refusal.ts';

const ACTIVITY = {
  create: 'vault_created',
  add: 'member_added',
  remove: 'member_removed',
  role: 'member_role_changed',
  newKey: 'vault_key_changed',
} as const;

function storeRecord(
  context: Context,
  state: VaultState,
  record: ApiVaultRecord,
  change: number,
): void {
  context.db.addVaultRecord({
    vaultId: state.vaultId,
    seq: state.seq,
    record: buffer(record.record),
    signature: buffer(record.signature),
    wraps: JSON.stringify(record.wraps),
    snapshot: record.snapshot === null ? null : JSON.stringify(record.snapshot),
    change,
  });
  context.db.setMembers(state.vaultId, state.members, change);
}

/** Runs inside the transaction of whoever calls it. */
export function addVault(
  context: Context,
  company: CompanyState,
  creator: string,
  setup: ApiVaultSetup,
  change: number,
): VaultState {
  const vaultId = setup.vaultId as VaultId;
  if (context.db.vault(vaultId) !== undefined) throw new Refusal('invalid_request');
  const state = applyVaultRecord(null, readVaultRecord(setup.record), vaultId, company);
  if (state?.members.has(creator as UserId) !== true || setup.info.epoch !== 1)
    throw new Refusal('invalid_request');
  const { companyId } = company;
  context.db.addVault({ id: vaultId, companyId, infoEpoch: 1, infoBox: buffer(setup.info.box) });
  storeRecord(context, state, setup.record, change);
  context.log(companyId, creator, 'vault_created', { vaultId });
  return state;
}

export function createVault(context: Context, caller: Caller, setup: ApiVaultSetup): void {
  const company = context.company(caller.companyId);
  context.change(caller.companyId, (change, keep) => {
    keep.vault = addVault(context, company, caller.userId, setup, change);
  });
}

function requireMember(
  context: Context,
  caller: Caller,
  vaultId: string,
  allowed: (role: MemberRole) => boolean = () => true,
): VaultState {
  const vault = context.db.vault(vaultId);
  // The same answer for "does not exist" and "not yours".
  if (vault?.companyId !== caller.companyId) throw new Refusal('not_a_member');
  const state = context.vaultState(vaultId as VaultId, caller.companyId);
  const role = state.members.get(caller.userId as UserId);
  if (role === undefined || context.db.user(caller.userId)?.active !== true)
    throw new Refusal('not_a_member');
  if (!allowed(role)) throw new Refusal('not_allowed');
  return state;
}
const isManager = (role: MemberRole) => role === 'manager';

export function vaultLog(context: Context, caller: Caller, vaultId: string): ApiVaultRecord[] {
  requireMember(context, caller, vaultId);
  return context.db.vaultRecords(vaultId).map(apiRecord);
}
export const apiRecord = (row: {
  record: Buffer;
  signature: Buffer;
  wraps: string;
  snapshot: string | null;
}): ApiVaultRecord => ({
  record: text(row.record),
  signature: text(row.signature),
  wraps: JSON.parse(row.wraps) as ApiVaultRecord['wraps'],
  snapshot: row.snapshot === null ? null : (JSON.parse(row.snapshot) as ApiVaultRecord['snapshot']),
});

export function appendVaultRecord(
  context: Context,
  caller: Caller,
  vaultId: string,
  request: AppendVaultRequest,
): void {
  const before = requireMember(context, caller, vaultId, isManager);
  context.change(caller.companyId, (change, keep) => {
    const signed = readVaultRecord(request.record);
    const record = decodeVaultRecord(signed.record);
    if (record?.actorId !== caller.userId) throw new Refusal('invalid_request');
    if (record.seq !== before.seq + 1) throw new Refusal('version_conflict');
    const company = context.company(caller.companyId);
    // Someone else changed the company meanwhile: the author has to look at it first.
    if (record.companySeq !== company.seq) throw new Refusal('version_conflict');
    const after = applyVaultRecord(before, signed, before.vaultId, company);
    if (after === undefined) throw new Refusal('invalid_request');

    if ((signed.snapshot !== null) !== (request.rekey !== null))
      throw new Refusal('invalid_request');
    if (signed.snapshot !== null && request.rekey !== null) {
      const heads = context.db.entryHeads(vaultId);
      const complete =
        heads.length === signed.snapshot.size &&
        heads.every((head) => {
          const listed = signed.snapshot?.get(head.entryId as EntryId);
          return listed?.version === head.version && equalBytes(listed.hash, head.hash);
        });
      // An entry was saved in between. The author has to start again from the newest state.
      if (!complete) throw new Refusal('version_conflict');
      const keys = new Map(request.rekey.entryKeys.map((k) => [k.entryId, k.wrappedKey]));
      const withContent = heads.filter((head) => head.hasContent);
      if (keys.size !== withContent.length) throw new Refusal('invalid_request');
      for (const { entryId } of withContent) {
        const wrappedKey = keys.get(entryId);
        if (wrappedKey === undefined) throw new Refusal('invalid_request');
        const key = { keyEpoch: after.epoch, wrappedKey: buffer(wrappedKey), change };
        context.db.setEntryKey(vaultId, entryId, key);
      }
      context.db.setVaultInfo(vaultId, after.epoch, buffer(request.rekey.info));
    }
    storeRecord(context, after, request.record, change);
    context.log(caller.companyId, caller.userId, ACTIVITY[record.action], {
      vaultId,
      subjectId: record.subjectId,
    });
    keep.vault = after;
  });
}

export function renameVault(
  context: Context,
  caller: Caller,
  vaultId: string,
  info: { epoch: number; box: string },
): void {
  const state = requireMember(context, caller, vaultId, isManager);
  if (info.epoch !== state.epoch) throw new Refusal('version_conflict');
  context.change(caller.companyId, () => {
    context.db.setVaultInfo(vaultId, info.epoch, buffer(info.box));
    context.log(caller.companyId, caller.userId, 'vault_renamed', { vaultId });
  });
}

export const apiEntry = (row: EntryRow): ApiEntry => ({
  entryId: row.entryId,
  version: row.version,
  record: text(row.record),
  signature: text(row.signature),
  keyEpoch: row.keyEpoch,
  wrappedKey: row.wrappedKey && text(row.wrappedKey),
  content: row.content && text(row.content),
});

/** Saves a version or a deletion, if it starts from the version the server has now. */
export function saveEntry(
  context: Context,
  caller: Caller,
  ids: { vaultId: string; entryId: string },
  baseVersion: number,
  record: ApiSigned,
  boxes: Pick<PutEntryRequest, 'keyEpoch' | 'wrappedKey' | 'content'> | null,
): void {
  const state = requireMember(context, caller, ids.vaultId, mayWrite);
  context.change(caller.companyId, (change) => {
    const current = context.db.entry(ids.vaultId, ids.entryId);
    if ((current?.version ?? 0) !== baseVersion)
      throw new Refusal('version_conflict', { current: current ? apiEntry(current) : null });
    const signed = { record: buffer(record.record), signature: buffer(record.signature) };
    // The key changed while this was written: the client has to encrypt again.
    if ((decodeEntryRecord(signed.record)?.epoch ?? 0) < state.epoch)
      throw new Refusal('version_conflict', { current: current ? apiEntry(current) : null });
    const content = boxes === null ? null : buffer(boxes.content);
    const head = current && {
      version: current.version,
      hash: current.hash,
      deleted: current.content === null,
    };
    const checked = checkEntryRecord(
      signed,
      { entryId: ids.entryId as EntryId, box: content, head },
      state,
      context.company(caller.companyId),
    );
    if (!checked.ok || checked.record.authorId !== caller.userId)
      throw new Refusal('invalid_request');
    if (checked.record.version !== baseVersion + 1) throw new Refusal('invalid_request');
    if (boxes !== null && boxes.keyEpoch !== state.epoch) throw new Refusal('invalid_request');
    context.db.setEntry({
      ...ids,
      version: checked.record.version,
      ...signed,
      hash: Buffer.from(checked.hash),
      keyEpoch: state.epoch,
      wrappedKey: boxes && buffer(boxes.wrappedKey),
      content,
      change,
    });
    const action =
      boxes === null ? 'entry_deleted' : baseVersion === 0 ? 'entry_created' : 'entry_changed';
    context.log(caller.companyId, caller.userId, action, {
      vaultId: ids.vaultId,
      subjectId: ids.entryId,
    });
  });
}
