import { sha1 } from '@noble/hashes/legacy.js';
import { BOX_TYPES, kdf, openBox, sealBox } from './box.ts';
import { bytesToHex, toBase64Url, utf8ToBytes } from './bytes.ts';
import { randomBytes, type AccountKey } from './keys.ts';
import { pad, unpad } from './vault.ts';

/**
 * The name a password has in the list of Have I Been Pwned. SHA-1 is broken and used here only
 * because that list needs it. The result must never be stored or leave the device.
 */
export const leakHash = (password: string): string =>
  bytesToHex(sha1(utf8ToBytes(password))).toUpperCase();

/** Recognises a password again without storing it. Worthless without the account key. */
export const passwordMark = (key: AccountKey, password: string): string =>
  toBase64Url(kdf(key, utf8ToBytes(password), 'besalock/v1/password-mark').subarray(0, 16));

/** Notes a client keeps for itself on the device, such as the results of a check. */
export function sealDeviceNotes(
  key: AccountKey,
  accountId: Uint8Array,
  notes: Uint8Array,
): Uint8Array {
  return sealBox(BOX_TYPES.deviceNotes, key, accountId, pad(notes), randomBytes(24));
}

export function openDeviceNotes(
  key: AccountKey,
  accountId: Uint8Array,
  box: Uint8Array,
): Uint8Array | undefined {
  const padded = openBox(BOX_TYPES.deviceNotes, key, accountId, box);
  return padded && unpad(padded);
}
