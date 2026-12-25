import {
  applyCompanyRecord,
  applyVaultRecord,
  idBytes,
  signEntryRecord,
  type ApiEntry,
  type ApiVaultRecord,
  type CompanyState,
  type EntryHead,
  type EntryId,
  type VaultId,
  type VaultState,
} from '@besalock/core';
import {
  asKey,
  fromBase64Url,
  newEntryKey,
  openUserSecrets,
  sealEntry,
  toBase64Url,
  unwrapVaultKey,
  utf8ToBytes,
  wrapEntryKey,
  type AccountKey,
} from '@besalock/crypto';
import type { TestDevice } from './lying-server.ts';

const bytes = (text: string) => fromBase64Url(text) ?? new Uint8Array();

interface Saved {
  keys: { accountId: string; companyId: string; secrets: string };
  cache: {
    companyLog: { record: string; signature: string }[];
    vaults: { vaultId: string; log: ApiVaultRecord[]; entries: ApiEntry[] }[];
  };
}

/** Takes a person's keys out of their device, to do what a dishonest colleague could do. */
export function forgerFrom(device: TestDevice, vaultId: string) {
  const saved = JSON.parse(device.storage.text ?? '') as Saved;
  const accountKey = asKey<AccountKey>(bytes(device.session.text ?? ''));
  const id = saved.keys.accountId as never;
  const secrets = openUserSecrets(accountKey, idBytes(id), bytes(saved.keys.secrets));
  if (secrets === undefined) throw new Error('No keys');
  let company: CompanyState | null = null;
  for (const r of saved.cache.companyLog)
    company =
      applyCompanyRecord(
        company,
        { record: bytes(r.record), signature: bytes(r.signature) },
        saved.keys.companyId as never,
      ) ?? null;
  const vault = saved.cache.vaults.find((v) => v.vaultId === vaultId);
  let state: VaultState | null = null;
  const states: VaultState[] = [];
  let key;
  for (const r of vault?.log ?? []) {
    if (company === null) break;
    const wraps = new Map(r.wraps.map((w) => [w.recipientId as never, bytes(w.wrapped)]));
    const snapshot =
      r.snapshot &&
      new Map(r.snapshot.map((e) => [e.entryId as never, { ...e, hash: bytes(e.hash) }]));
    const signed = { record: bytes(r.record), signature: bytes(r.signature), wraps, snapshot };
    state = applyVaultRecord(state, signed, vaultId as VaultId, company) ?? null;
    if (state === null) break;
    states.push(state);
    const own = wraps.get(id);
    const ref = { vaultId: idBytes(vaultId), epoch: state.epoch, recipientId: idBytes(id) };
    if (own !== undefined) key = unwrapVaultKey(secrets.sharing, ref, own);
  }
  if (state === null || company === null || key === undefined) throw new Error('No vault');
  const vaultKey = key;

  /** An entry that is perfectly made, except that this person may not write it. */
  const entry = (
    entryId: string,
    content: object,
    head?: EntryHead,
    at: VaultState = states.at(-1) as VaultState,
  ): ApiEntry => {
    const version = (head?.version ?? 0) + 1;
    const ref = { vaultId: idBytes(vaultId), entryId: idBytes(entryId), version };
    const own = newEntryKey();
    const box = sealEntry(own, ref, utf8ToBytes(JSON.stringify(content)));
    const author = { id, key: secrets.signing };
    const signed = signEntryRecord(at, entryId as EntryId, head, author, box);
    return {
      record: toBase64Url(signed.record),
      signature: toBase64Url(signed.signature),
      entryId,
      version,
      keyEpoch: at.epoch,
      wrappedKey: toBase64Url(wrapEntryKey(vaultKey, ref, at.epoch, own)),
      content: toBase64Url(box),
    };
  };
  return { id: id as string, secrets, company, state, states, entry };
}
