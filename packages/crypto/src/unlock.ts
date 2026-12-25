import { argon2id } from '@noble/hashes/argon2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { BOX_TYPES, kdf, openBox, sealBox } from './box.ts';
import { concatBytes, u8, utf8ToBytes } from './bytes.ts';
import { asKey, randomBytes, type AccountKey, type AuthSeed, type UnlockKey } from './keys.ts';

/** Part of format 1. Never read from a server, a file or a setting. */
const ARGON2 = { m: 64 * 1024, t: 3, p: 1, dkLen: 32 } as const;

/** Opens the account key, and proves to the server who is signing in. */
export interface UnlockKeys {
  unlock: UnlockKey;
  auth: AuthSeed;
}

/** Not exported from the package. */
export const stretch = (passphrase: string, salt: Uint8Array): Uint8Array =>
  argon2id(utf8ToBytes(passphrase.normalize('NFKC')), salt, ARGON2);

/** Takes about half a second on purpose. Run it in a worker. */
export function unlockWithPassphrase(
  passphrase: string,
  secretKey: Uint8Array,
  accountId: Uint8Array,
): UnlockKeys {
  if (secretKey.length !== 16 || accountId.length !== 16) throw new RangeError('Wrong length');
  const salt = kdf(secretKey, accountId, 'besalock/v1/argon-salt').subarray(0, 16);
  const stretched = stretch(passphrase, salt);
  const both = concatBytes(stretched, secretKey);
  return {
    unlock: asKey(kdf(both, accountId, 'besalock/v1/unlock')),
    auth: asKey(kdf(both, accountId, 'besalock/v1/auth')),
  };
}

export function unlockWithRecoveryKey(recoveryKey: Uint8Array, accountId: Uint8Array): UnlockKeys {
  if (recoveryKey.length !== 32 || accountId.length !== 16) throw new RangeError('Wrong length');
  return {
    unlock: asKey(kdf(recoveryKey, accountId, 'besalock/v1/unlock-recovery')),
    auth: asKey(kdf(recoveryKey, accountId, 'besalock/v1/auth-recovery')),
  };
}

/** What the passkey is asked for. Always computed here, never taken from a server. */
export function passkeyPrfInput(accountId: Uint8Array): Uint8Array {
  return sha256(concatBytes(utf8ToBytes('besalock/v1/prf'), accountId));
}

export function unlockWithPasskey(prfOutput: Uint8Array, accountId: Uint8Array): UnlockKeys {
  if (prfOutput.length !== 32 || accountId.length !== 16) throw new RangeError('Wrong length');
  return {
    unlock: asKey(kdf(prfOutput, accountId, 'besalock/v1/unlock-passkey')),
    auth: asKey(kdf(prfOutput, accountId, 'besalock/v1/auth-passkey')),
  };
}

export const UNLOCK_METHODS = { passphrase: 1, passkey: 2, recovery: 3 } as const;
export type UnlockMethod = keyof typeof UNLOCK_METHODS;

export interface MethodRef {
  accountId: Uint8Array;
  method: UnlockMethod;
  methodId: Uint8Array;
}
const methodContext = (ref: MethodRef) =>
  concatBytes(ref.accountId, u8(UNLOCK_METHODS[ref.method]), ref.methodId);

export function wrapAccountKey(unlock: UnlockKey, ref: MethodRef, key: AccountKey): Uint8Array {
  return sealBox(BOX_TYPES.accountKey, unlock, methodContext(ref), key, randomBytes(24));
}

export function unwrapAccountKey(
  unlock: UnlockKey,
  ref: MethodRef,
  box: Uint8Array,
): AccountKey | undefined {
  const key = openBox(BOX_TYPES.accountKey, unlock, methodContext(ref), box);
  return key?.length === 32 ? asKey(key) : undefined;
}
