import { ed25519 } from '@noble/curves/ed25519.js';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { kdf } from './box.ts';
import { concatBytes, equalBytes, utf8ToBytes } from './bytes.ts';
import type { AuthSeed, ReleaseSeed, RootSeed, SigningSeed } from './keys.ts';

const LABELS = {
  auth: 'besalock/v1/sig/auth',
  companyLog: 'besalock/v1/sig/company-log',
  vaultLog: 'besalock/v1/sig/vault-log',
  entry: 'besalock/v1/sig/entry',
  release: 'besalock/v1/sig/release',
} as const;

/** What a signature is for. One made for a vault log is worthless for an entry. */
export type Purpose = keyof typeof LABELS;

/** Which kind of key may sign for a purpose. */
interface Signers {
  auth: AuthSeed;
  companyLog: RootSeed;
  vaultLog: SigningSeed;
  entry: SigningSeed;
  release: ReleaseSeed;
}

const message = (purpose: Purpose, record: Uint8Array) =>
  concatBytes(utf8ToBytes(LABELS[purpose]), record);

export function sign<P extends Purpose>(
  purpose: P,
  key: Signers[P],
  record: Uint8Array,
): Uint8Array {
  return ed25519.sign(message(purpose, record), key);
}

export function verify(
  purpose: Purpose,
  publicKey: Uint8Array,
  record: Uint8Array,
  signature: Uint8Array,
): boolean {
  if (publicKey.length !== 32 || signature.length !== 64) return false;
  try {
    // Strict rules of RFC 8032, so that everyone agrees on what is valid.
    return ed25519.verify(signature, message(purpose, record), publicKey, { zip215: false });
  } catch {
    return false;
  }
}

export function signingPublicKey(key: AuthSeed | ReleaseSeed | RootSeed | SigningSeed): Uint8Array {
  return ed25519.getPublicKey(key);
}

export const hash = (bytes: Uint8Array): Uint8Array => sha256(bytes);

/** The hash that chains log records and names entry versions. Covers the signature. */
export function recordHash(
  purpose: Purpose,
  record: Uint8Array,
  signature: Uint8Array,
): Uint8Array {
  return sha256(concatBytes(message(purpose, record), signature));
}

export interface InvitationAnswer {
  userId: Uint8Array;
  signingKey: Uint8Array;
  sharingKey: Uint8Array;
}

/** Proves that the keys come from the person who received the link. */
export function invitationMac(
  secret: Uint8Array,
  invitationId: Uint8Array,
  answer: InvitationAnswer,
): Uint8Array {
  if (secret.length !== 16) throw new RangeError('Wrong secret length');
  const key = kdf(secret, invitationId, 'besalock/v1/invite');
  return hmac(sha256, key, concatBytes(answer.userId, answer.signingKey, answer.sharingKey));
}

export function checkInvitationMac(
  secret: Uint8Array,
  invitationId: Uint8Array,
  answer: InvitationAnswer,
  mac: Uint8Array,
): boolean {
  return equalBytes(invitationMac(secret, invitationId, answer), mac);
}

/**
 * Any owner can work it out again, so it never has to be stored. The email is part of it: a
 * server that shows another email beside an answer makes the check fail.
 */
export function invitationSecret(
  rootKey: RootSeed,
  invitationId: Uint8Array,
  email: string,
): Uint8Array {
  const salt = sha256(concatBytes(invitationId, utf8ToBytes(email)));
  return kdf(rootKey, salt, 'besalock/v1/invite-secret').slice(0, 16);
}
