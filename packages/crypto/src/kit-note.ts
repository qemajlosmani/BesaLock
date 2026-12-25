import { BOX_TYPES, openBox, sealBox } from './box.ts';
import { randomBytes, type AccountKey } from './keys.ts';
import { pad, unpad } from './vault.ts';

/**
 * Says that a recovery kit was confirmed. The server stores it but cannot write one, so it cannot
 * make a person believe in a kit that nobody has.
 */
export function sealKitNote(key: AccountKey, accountId: Uint8Array, note: Uint8Array): Uint8Array {
  return sealBox(BOX_TYPES.kitNote, key, accountId, pad(note), randomBytes(24));
}

export function openKitNote(
  key: AccountKey,
  accountId: Uint8Array,
  box: Uint8Array,
): Uint8Array | undefined {
  const padded = openBox(BOX_TYPES.kitNote, key, accountId, box);
  return padded && unpad(padded);
}
