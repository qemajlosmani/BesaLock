import { BOX_TYPES, openBox, sealBox } from './box.ts';
import { concatBytes, u32, u64 } from './bytes.ts';
import { asKey, randomBytes, type EntryKey, type VaultKey } from './keys.ts';

const PADDING = 256;

export interface EntryRef {
  vaultId: Uint8Array;
  entryId: Uint8Array;
  version: number;
}
const contentContext = (ref: EntryRef) => concatBytes(ref.vaultId, ref.entryId, u64(ref.version));

/** `u32(length) || content || zeros`, up to a multiple of 256 bytes. */
export function pad(content: Uint8Array): Uint8Array {
  const padded = new Uint8Array(Math.ceil((content.length + 4) / PADDING) * PADDING);
  padded.set(u32(content.length));
  padded.set(content, 4);
  return padded;
}

export function unpad(padded: Uint8Array): Uint8Array | undefined {
  if (padded.length === 0 || padded.length % PADDING !== 0) return undefined;
  const length = new DataView(padded.buffer, padded.byteOffset).getUint32(0);
  if (Math.ceil((length + 4) / PADDING) * PADDING !== padded.length) return undefined;
  if (padded.subarray(4 + length).some((byte) => byte !== 0)) return undefined;
  return padded.slice(4, 4 + length);
}

export function sealEntry(key: EntryKey, ref: EntryRef, content: Uint8Array): Uint8Array {
  const type = BOX_TYPES.entryContent;
  return sealBox(type, key, contentContext(ref), pad(content), randomBytes(24));
}

export function openEntry(key: EntryKey, ref: EntryRef, box: Uint8Array): Uint8Array | undefined {
  const padded = openBox(BOX_TYPES.entryContent, key, contentContext(ref), box);
  return padded && unpad(padded);
}

/** `epoch` is the one of the vault key that wraps, which can be newer than the entry's own. */
export function wrapEntryKey(
  vaultKey: VaultKey,
  ref: EntryRef,
  epoch: number,
  key: EntryKey,
): Uint8Array {
  const context = concatBytes(contentContext(ref), u32(epoch));
  return sealBox(BOX_TYPES.entryKey, vaultKey, context, key, randomBytes(24));
}

export function unwrapEntryKey(
  vaultKey: VaultKey,
  ref: EntryRef,
  epoch: number,
  box: Uint8Array,
): EntryKey | undefined {
  const context = concatBytes(contentContext(ref), u32(epoch));
  const key = openBox(BOX_TYPES.entryKey, vaultKey, context, box);
  return key?.length === 32 ? asKey(key) : undefined;
}

export function sealVaultInfo(
  vaultKey: VaultKey,
  vaultId: Uint8Array,
  epoch: number,
  info: Uint8Array,
): Uint8Array {
  const context = concatBytes(vaultId, u32(epoch));
  return sealBox(BOX_TYPES.vaultInfo, vaultKey, context, pad(info), randomBytes(24));
}

export function openVaultInfo(
  vaultKey: VaultKey,
  vaultId: Uint8Array,
  epoch: number,
  box: Uint8Array,
): Uint8Array | undefined {
  const context = concatBytes(vaultId, u32(epoch));
  const padded = openBox(BOX_TYPES.vaultInfo, vaultKey, context, box);
  return padded && unpad(padded);
}
