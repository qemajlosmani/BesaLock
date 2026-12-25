import { randomBytes } from '@noble/hashes/utils.js';

declare const kind: unique symbol;
/** 32 bytes with a purpose. Using a vault key where an entry key belongs does not compile. */
export type Key<K extends string> = Uint8Array & { readonly [kind]: K };

export type UnlockKey = Key<'unlock'>;
export type AuthSeed = Key<'auth'>;
export type AccountKey = Key<'account'>;
export type VaultKey = Key<'vault'>;
export type EntryKey = Key<'entry'>;
export type RootSeed = Key<'root'>;
export type ReleaseSeed = Key<'release'>;
export type SigningSeed = Key<'signing'>;
export type SharingSeed = Key<'sharing'>;

export function asKey<K extends Key<string>>(bytes: Uint8Array): K {
  if (bytes.length !== 32) throw new RangeError('A key has 32 bytes');
  return bytes as K;
}

export const newAccountKey = () => asKey<AccountKey>(randomBytes(32));
export const newVaultKey = () => asKey<VaultKey>(randomBytes(32));
export const newEntryKey = () => asKey<EntryKey>(randomBytes(32));
export const newRootSeed = () => asKey<RootSeed>(randomBytes(32));
export const newReleaseSeed = () => asKey<ReleaseSeed>(randomBytes(32));
export const newSecretKey = () => randomBytes(16);
export const newRecoveryKey = () => randomBytes(32);
export const newId = () => randomBytes(16);
export { randomBytes };
