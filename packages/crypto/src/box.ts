import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, concatBytes, equalBytes, u8, utf8ToBytes } from './bytes.ts';

/** HKDF-SHA-256 with 32 bytes of output. */
export function kdf(key: Uint8Array, salt: Uint8Array, info: string): Uint8Array {
  return hkdf(sha256, key, salt, utf8ToBytes(info), 32);
}

export const BOX_FORMAT = 0x01;
export const BOX_OVERHEAD = 74;
export const BOX_TYPES = {
  accountKey: 0x01,
  userSecrets: 0x02,
  vaultKey: 0x03,
  entryKey: 0x04,
  entryContent: 0x05,
  vaultInfo: 0x06,
  rootKey: 0x07,
  exportFile: 0x08,
  deviceNotes: 0x09,
  kitNote: 0x0a,
} as const;
export type BoxType = (typeof BOX_TYPES)[keyof typeof BOX_TYPES];

function derive(key: Uint8Array, nonce: Uint8Array, type: BoxType) {
  const suffix = bytesToHex(u8(type));
  return {
    commitment: kdf(key, nonce, `besalock/v1/commit/${suffix}`),
    encryptionKey: kdf(key, nonce, `besalock/v1/seal/${suffix}`),
  };
}

/**
 * The only way anything is encrypted, see docs/data-formats.md, "Sealed box".
 * Not exported from the package: callers never choose a type, context or nonce.
 */
export function sealBox(
  type: BoxType,
  key: Uint8Array,
  context: Uint8Array,
  plaintext: Uint8Array,
  nonce: Uint8Array,
): Uint8Array {
  if (key.length !== 32 || nonce.length !== 24) throw new RangeError('Wrong key or nonce length');
  const { commitment, encryptionKey } = derive(key, nonce, type);
  const associated = concatBytes(u8(BOX_FORMAT), u8(type), commitment, context);
  const ciphertext = xchacha20poly1305(encryptionKey, nonce, associated).encrypt(plaintext);
  return concatBytes(u8(BOX_FORMAT), u8(type), nonce, commitment, ciphertext);
}

/** Every failure looks the same, so that nobody learns which check failed. */
export function openBox(
  type: BoxType,
  key: Uint8Array,
  context: Uint8Array,
  box: Uint8Array,
): Uint8Array | undefined {
  if (key.length !== 32 || box.length < BOX_OVERHEAD) return undefined;
  if (box[0] !== BOX_FORMAT || box[1] !== type) return undefined;
  const nonce = box.subarray(2, 26);
  const { commitment, encryptionKey } = derive(key, nonce, type);
  if (!equalBytes(box.subarray(26, 58), commitment)) return undefined;
  const associated = concatBytes(u8(BOX_FORMAT), u8(type), commitment, context);
  try {
    return xchacha20poly1305(encryptionKey, nonce, associated).decrypt(box.subarray(58));
  } catch {
    return undefined;
  }
}
