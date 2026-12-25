import {
  decodeSetupCode,
  idBytes,
  idFrom,
  signSignIn,
  type AccountKeys,
  type ApiAccountSetup,
  type ApiMethod,
  type ApiPasskey,
  type AuthMethod,
  type CompanyId,
  type UserId,
} from '@besalock/core';
import {
  fromBase64Url,
  newAccountKey,
  newId,
  newRecoveryKey,
  newSecretKey,
  newUserSecrets,
  openUserSecrets,
  publicKeysOf,
  sealUserSecrets,
  signingPublicKey,
  toBase64Url,
  unlockWithPasskey,
  unlockWithPassphrase,
  unlockWithRecoveryKey,
  unwrapAccountKey,
  wrapAccountKey,
  type AccountKey,
  type AuthSeed,
  type UnlockKeys,
} from '@besalock/crypto';
import type { Reader } from './replica.ts';

export const bytesOf = (text: string): Uint8Array => fromBase64Url(text) ?? new Uint8Array();

/** Wraps the account key for one way of unlocking, and names the key that signs in. */
function methodFor(
  accountId: string,
  method: AuthMethod,
  keys: UnlockKeys,
  accountKey: AccountKey,
): ApiMethod {
  const methodId = newId();
  const ref = { accountId: idBytes(accountId), method, methodId };
  return {
    method,
    methodId: idFrom(methodId),
    authKey: toBase64Url(signingPublicKey(keys.auth)),
    wrappedAccountKey: toBase64Url(wrapAccountKey(keys.unlock, ref, accountKey)),
  };
}

export function passphraseMethod(
  passphrase: string,
  secretKey: Uint8Array,
  accountId: string,
  accountKey: AccountKey,
) {
  const keys = unlockWithPassphrase(passphrase, secretKey, idBytes(accountId));
  return { ...methodFor(accountId, 'passphrase', keys, accountKey), method: 'passphrase' as const };
}

export function recoveryMethod(recoveryKey: Uint8Array, accountId: string, accountKey: AccountKey) {
  const keys = unlockWithRecoveryKey(recoveryKey, idBytes(accountId));
  return { ...methodFor(accountId, 'recovery', keys, accountKey), method: 'recovery' as const };
}

export function newPasskey(
  prf: Uint8Array,
  accountId: string,
  accountKey: AccountKey,
  chosen: { credentialId: string; name: string },
): Omit<ApiPasskey, 'createdAt'> {
  const keys = unlockWithPasskey(prf, idBytes(accountId));
  const methodId = newId();
  const ref = { accountId: idBytes(accountId), method: 'passkey', methodId } as const;
  return {
    ...chosen,
    methodId: idFrom(methodId),
    authKey: toBase64Url(signingPublicKey(keys.auth)),
    wrappedAccountKey: toBase64Url(wrapAccountKey(keys.unlock, ref, accountKey)),
  };
}

export function openWithPasskey(
  keys: AccountKeys,
  credentialId: string,
  unlock: UnlockKeys,
): AccountKey | undefined {
  const found = keys.passkeys.find((passkey) => passkey.credentialId === credentialId);
  if (found === undefined) return undefined;
  const accountId = idBytes(keys.accountId);
  const ref = { accountId, method: 'passkey', methodId: idBytes(found.methodId) } as const;
  return unwrapAccountKey(unlock.unlock, ref, bytesOf(found.wrappedAccountKey));
}

/** All keys of a new person. Made on their first device and nowhere else. */
export function newAccount(passphrase: string, deviceName: string) {
  const id: UserId = idFrom(newId());
  const accountId = idBytes(id);
  const secretKey = newSecretKey();
  const recoveryKey = newRecoveryKey();
  const accountKey = newAccountKey();
  const secrets = newUserSecrets();
  const setup: ApiAccountSetup = {
    accountId: id,
    secrets: toBase64Url(sealUserSecrets(accountKey, accountId, secrets)),
    passphrase: passphraseMethod(passphrase, secretKey, id, accountKey),
    recovery: recoveryMethod(recoveryKey, id, accountKey),
    device: { deviceId: idFrom(newId()), name: deviceName },
  };
  return {
    id,
    secretKey,
    recoveryKey,
    accountKey,
    secrets,
    publicKeys: publicKeysOf(secrets),
    setup,
  };
}

export function openAccountKey(
  keys: AccountKeys,
  method: AuthMethod,
  unlock: UnlockKeys,
): AccountKey | undefined {
  const found = keys.methods.find((m) => m.method === method);
  if (found === undefined) return undefined;
  const accountId = idBytes(keys.accountId);
  const ref = { accountId, method, methodId: idBytes(found.methodId) };
  return unwrapAccountKey(unlock.unlock, ref, bytesOf(found.wrappedAccountKey));
}

export function openReader(
  keys: AccountKeys,
  accountKey: AccountKey,
  pin: Uint8Array,
): Reader | undefined {
  const secrets = openUserSecrets(accountKey, idBytes(keys.accountId), bytesOf(keys.secrets));
  return (
    secrets && {
      id: keys.accountId as UserId,
      companyId: keys.companyId as CompanyId,
      pin,
      secrets,
      publicKeys: publicKeysOf(secrets),
    }
  );
}

export const signChallenge = (
  origin: string,
  accountId: string,
  deviceId: string,
  challenge: string,
  key: AuthSeed,
): string =>
  toBase64Url(signSignIn({ origin, accountId, deviceId, challenge: bytesOf(challenge) }, key));

/** The extension has to ask for access to the server before it can use the code. */
export const serverOfSetupCode = (code: string): string | undefined =>
  decodeSetupCode(code)?.server;
