import { ed25519 } from '@noble/curves/ed25519.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { ml_kem768_x25519 as xwing } from '@noble/post-quantum/hybrid.js';
import { BOX_TYPES, kdf, openBox, sealBox, type BoxType } from './box.ts';
import { concatBytes, u32 } from './bytes.ts';
import {
  asKey,
  randomBytes,
  type AccountKey,
  type RootSeed,
  type SharingSeed,
  type SigningSeed,
  type VaultKey,
} from './keys.ts';

export const SHARING_KEY_LENGTH = 1216;
export const WRAPPED_KEY_LENGTH = 1226;
const CIPHERTEXT_LENGTH = 1120;

export interface UserSecrets {
  signing: SigningSeed;
  sharing: SharingSeed;
}
export interface UserPublicKeys {
  /** Ed25519, 32 bytes. */
  signing: Uint8Array;
  /** X-Wing, 1216 bytes. */
  sharing: Uint8Array;
}

export const newUserSecrets = (): UserSecrets => ({
  signing: asKey(randomBytes(32)),
  sharing: asKey(randomBytes(32)),
});

export function publicKeysOf(secrets: UserSecrets): UserPublicKeys {
  return {
    signing: ed25519.getPublicKey(secrets.signing),
    sharing: xwing.keygen(secrets.sharing).publicKey,
  };
}

export function sealUserSecrets(
  accountKey: AccountKey,
  accountId: Uint8Array,
  secrets: UserSecrets,
): Uint8Array {
  const plaintext = concatBytes(secrets.signing, secrets.sharing);
  return sealBox(BOX_TYPES.userSecrets, accountKey, accountId, plaintext, randomBytes(24));
}

export function openUserSecrets(
  accountKey: AccountKey,
  accountId: Uint8Array,
  box: Uint8Array,
): UserSecrets | undefined {
  const plaintext = openBox(BOX_TYPES.userSecrets, accountKey, accountId, box);
  if (plaintext?.length !== 64) return undefined;
  return { signing: asKey(plaintext.slice(0, 32)), sharing: asKey(plaintext.slice(32)) };
}

/** Not exported from the package. `seeds` makes the result repeatable for test vectors. */
export function wrapFor(
  type: BoxType,
  label: string,
  recipient: Uint8Array,
  context: Uint8Array,
  key: Uint8Array,
  seeds: { kem: Uint8Array; nonce: Uint8Array },
): Uint8Array {
  if (recipient.length !== SHARING_KEY_LENGTH) throw new RangeError('Wrong public key length');
  const { cipherText, sharedSecret } = xwing.encapsulate(recipient, seeds.kem);
  const boxKey = kdf(sharedSecret, sha256(cipherText), label);
  const fullContext = concatBytes(context, sha256(recipient));
  return concatBytes(cipherText, sealBox(type, boxKey, fullContext, key, seeds.nonce));
}

function unwrapWith(
  type: BoxType,
  label: string,
  own: SharingSeed,
  context: Uint8Array,
  wrapped: Uint8Array,
): Uint8Array | undefined {
  if (wrapped.length !== WRAPPED_KEY_LENGTH) return undefined;
  const { publicKey, secretKey } = xwing.keygen(own);
  const cipherText = wrapped.subarray(0, CIPHERTEXT_LENGTH);
  try {
    const boxKey = kdf(xwing.decapsulate(cipherText, secretKey), sha256(cipherText), label);
    const fullContext = concatBytes(context, sha256(publicKey));
    return openBox(type, boxKey, fullContext, wrapped.subarray(CIPHERTEXT_LENGTH));
  } catch {
    return undefined;
  }
}

const freshSeeds = () => ({ kem: randomBytes(64), nonce: randomBytes(24) });

export interface VaultKeyRef {
  vaultId: Uint8Array;
  epoch: number;
  recipientId: Uint8Array;
}
export const vaultKeyContext = (ref: VaultKeyRef) =>
  concatBytes(ref.vaultId, u32(ref.epoch), ref.recipientId);
export const VAULT_WRAP = 'besalock/v1/vault-wrap';
export const ROOT_WRAP = 'besalock/v1/root-wrap';

/** `recipient` must come from the verified company log, never straight from the server. */
export function wrapVaultKey(recipient: Uint8Array, ref: VaultKeyRef, key: VaultKey): Uint8Array {
  const context = vaultKeyContext(ref);
  return wrapFor(BOX_TYPES.vaultKey, VAULT_WRAP, recipient, context, key, freshSeeds());
}

/** Does not prove who wrapped the key. Check its hash against the signed vault log first. */
export function unwrapVaultKey(
  own: SharingSeed,
  ref: VaultKeyRef,
  wrapped: Uint8Array,
): VaultKey | undefined {
  const key = unwrapWith(BOX_TYPES.vaultKey, VAULT_WRAP, own, vaultKeyContext(ref), wrapped);
  return key?.length === 32 ? asKey(key) : undefined;
}

export interface RootKeyRef {
  companyId: Uint8Array;
  ownerId: Uint8Array;
}
export function wrapRootKey(recipient: Uint8Array, ref: RootKeyRef, key: RootSeed): Uint8Array {
  const context = concatBytes(ref.companyId, ref.ownerId);
  return wrapFor(BOX_TYPES.rootKey, ROOT_WRAP, recipient, context, key, freshSeeds());
}

export function unwrapRootKey(
  own: SharingSeed,
  ref: RootKeyRef,
  wrapped: Uint8Array,
): RootSeed | undefined {
  const context = concatBytes(ref.companyId, ref.ownerId);
  const key = unwrapWith(BOX_TYPES.rootKey, ROOT_WRAP, own, context, wrapped);
  return key?.length === 32 ? asKey(key) : undefined;
}
