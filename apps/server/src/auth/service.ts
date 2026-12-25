import {
  MAX_PASSKEYS,
  verifySignIn,
  type AccountKeys,
  type ApiRecovery,
  type ReplaceRecoveryRequest,
  type ApiAccountSetup,
  type ApiMethod,
  type ApiPasskey,
  type AuthMethod,
  type CompanyId,
  type SignInMethod,
} from '@besalock/core';
import { equalBytes, hash, randomBytes } from '@besalock/crypto';
import { buffer, text, type Caller, type Context } from '../context.ts';
import { Refusal } from '../refusal.ts';

const CHALLENGE_LIFETIME = 60_000;
const PER_ACCOUNT = 10;
const PER_ADDRESS = 100;
const tokenHash = (token: Uint8Array) => Buffer.from(hash(token));

/** Always answers, also for unknown accounts, so that nobody can find out who exists. */
export function createChallenge(context: Context, accountId: string, address: string): string {
  if (!context.signIns.allow(`challenge ${address}`, PER_ADDRESS * 2))
    throw new Refusal('too_many_attempts');
  const challenge = randomBytes(32);
  const now = context.now();
  const row = { hash: tokenHash(challenge), accountId, expiresAt: now + CHALLENGE_LIFETIME };
  context.db.addChallenge(row, now);
  return text(challenge);
}

interface Proof {
  accountId: string;
  deviceId: string;
  method: SignInMethod;
  challenge: string;
  signature: string;
}

/** Checks a signed challenge. A challenge works once, whether the signature is right or not. */
function checkProof(context: Context, proof: Proof, address: string): void {
  const { signIns } = context;
  const account = `account ${proof.accountId}`;
  if (!signIns.allow(`address ${address}`, PER_ADDRESS) || !signIns.allow(account, PER_ACCOUNT))
    throw new Refusal('too_many_attempts');
  const challenge = buffer(proof.challenge);
  const stored = context.db.takeChallenge(tokenHash(challenge));
  const { db } = context;
  const keys =
    proof.method === 'passkey'
      ? db.passkeys(proof.accountId)
      : db.methods(proof.accountId).filter((m) => m.method === proof.method);
  const signed = { ...proof, origin: context.config.origin, challenge };
  const valid =
    stored?.accountId === proof.accountId &&
    stored.expiresAt >= context.now() &&
    keys.some(({ authKey }) => verifySignIn(signed, authKey, buffer(proof.signature)));
  if (!valid) {
    const user = context.db.user(proof.accountId);
    if (user !== undefined) context.log(user.companyId, user.id, 'sign_in_failed');
    throw new Refusal('wrong_credentials');
  }
  signIns.forget(account);
}

export function startSession(
  context: Context,
  userId: string,
  device: { deviceId: string; name: string },
): string {
  const token = randomBytes(32);
  const now = context.now();
  context.db.setDevice({
    userId,
    ...device,
    tokenHash: tokenHash(token),
    createdAt: now,
    lastSeenAt: now,
  });
  return text(token);
}

export function accountKeys(context: Context, userId: string): AccountKeys {
  const user = context.db.user(userId);
  if (user === undefined) throw new Refusal('not_found');
  return {
    accountId: user.id,
    companyId: user.companyId,
    email: user.email,
    secrets: text(user.secrets),
    methods: context.db.methods(userId).map((m) => ({
      method: m.method,
      methodId: m.methodId,
      authKey: text(m.authKey),
      wrappedAccountKey: text(m.wrappedAccountKey),
    })),
    passkeys: context.db.passkeys(userId).map((p) => ({
      methodId: p.methodId,
      authKey: text(p.authKey),
      wrappedAccountKey: text(p.wrappedAccountKey),
      credentialId: text(p.credentialId),
      name: p.name,
      createdAt: p.createdAt,
    })),
  };
}

export function signIn(
  context: Context,
  request: Omit<Proof, 'deviceId'> & { device: { deviceId: string; name: string } },
  address: string,
): { token: string; keys: AccountKeys } {
  checkProof(context, { ...request, deviceId: request.device.deviceId }, address);
  const user = context.db.user(request.accountId);
  // A person removed from the company cannot sign in. One who still waits for an owner can.
  if (user === undefined || isRevoked(context, user)) throw new Refusal('wrong_credentials');
  return context.db.transaction(() => {
    const token = startSession(context, user.id, request.device);
    context.log(user.companyId, user.id, 'signed_in');
    return { token, keys: accountKeys(context, user.id) };
  });
}

const isRevoked = (context: Context, user: { id: string; companyId: string }): boolean => {
  const known = context.company(user.companyId as CompanyId).users.get(user.id as never);
  return known !== undefined && known.revokedAt !== null;
};

/** Finds the device behind a session token. Only the hash of a token is stored. */
export function callerOf(context: Context, token: string): Caller {
  let bytes: Buffer;
  try {
    bytes = buffer(token);
  } catch {
    throw new Refusal('not_signed_in');
  }
  const wanted = tokenHash(bytes);
  const device = bytes.length === 32 ? context.db.deviceByToken(wanted) : undefined;
  const user = device && context.db.user(device.userId);
  if (device === undefined || user === undefined || !equalBytes(device.tokenHash, wanted))
    throw new Refusal('not_signed_in');
  const now = context.now();
  if (now - device.lastSeenAt > 60_000) context.db.touchDevice(device, now);
  return {
    userId: user.id,
    deviceId: device.deviceId,
    companyId: user.companyId as CompanyId,
  };
}

const methodRow = (userId: string, m: ApiMethod) => ({
  userId,
  method: m.method,
  methodId: m.methodId,
  authKey: buffer(m.authKey),
  wrappedAccountKey: buffer(m.wrappedAccountKey),
  note: null,
});

/** Stores a new person. Runs inside the transaction of whoever calls it. */
export function addAccount(
  context: Context,
  companyId: CompanyId,
  email: string,
  setup: ApiAccountSetup,
  owner: { active: boolean; rootWrap: Buffer | null },
): string {
  if (context.db.user(setup.accountId) !== undefined) throw new Refusal('invalid_request');
  if (context.db.userByEmail(email) !== undefined) throw new Refusal('email_taken');
  context.db.addUser({
    id: setup.accountId,
    companyId,
    email,
    secrets: buffer(setup.secrets),
    createdAt: context.now(),
    ...owner,
  });
  context.db.setMethod(methodRow(setup.accountId, setup.passphrase));
  context.db.setMethod(methodRow(setup.accountId, setup.recovery));
  return startSession(context, setup.accountId, setup.device);
}

/** A stolen session token alone cannot change the passphrase: it needs a fresh signature. */
export function replacePassphrase(
  context: Context,
  caller: Caller,
  request: {
    approvedBy: AuthMethod;
    challenge: string;
    signature: string;
    passphrase: ApiMethod;
  },
  address: string,
): void {
  const { challenge, signature, approvedBy: method } = request;
  const proof = {
    accountId: caller.userId,
    deviceId: caller.deviceId,
    method,
    challenge,
    signature,
  };
  checkProof(context, proof, address);
  context.db.transaction(() => {
    context.db.setMethod(methodRow(caller.userId, request.passphrase));
    context.db.removeOtherDevices(caller.userId, caller.deviceId);
    context.log(caller.companyId, caller.userId, 'passphrase_changed');
  });
}

const recoveryRow = (context: Context, userId: string) => {
  const row = context.db.methods(userId).find(({ method }) => method === 'recovery');
  if (row === undefined) throw new Refusal('not_found');
  return row;
};

export function recoveryOf(context: Context, userId: string): ApiRecovery {
  const { methodId, authKey, wrappedAccountKey, note } = recoveryRow(context, userId);
  return {
    recovery: {
      method: 'recovery',
      methodId,
      authKey: text(authKey),
      wrappedAccountKey: text(wrappedAccountKey),
    },
    note: note && text(note),
  };
}

/** The old recovery key stops working in the same moment. Of two devices the slower is refused. */
export function replaceRecovery(
  context: Context,
  caller: Caller,
  request: ReplaceRecoveryRequest,
  address: string,
): void {
  const { challenge, signature, approvedBy: method, replaces, recovery, note } = request;
  const { userId: accountId, deviceId, companyId } = caller;
  checkProof(context, { accountId, deviceId, method, challenge, signature }, address);
  context.change(companyId, () => {
    if (recoveryRow(context, accountId).methodId !== replaces)
      throw new Refusal('version_conflict');
    if (recovery.methodId === replaces) throw new Refusal('invalid_request');
    context.db.setMethod({ ...methodRow(accountId, recovery), note: buffer(note) });
    context.log(companyId, accountId, 'recovery_replaced');
  });
}

/**
 * For the kit of the setup. An open session is enough: a note that was not sealed with the
 * account key counts for nothing, and the way in stays the same.
 */
export function setKitNote(
  context: Context,
  { userId, companyId }: Caller,
  { methodId, note }: { methodId: string; note: string },
): void {
  context.change(companyId, () => {
    const row = recoveryRow(context, userId);
    if (row.methodId !== methodId) throw new Refusal('version_conflict');
    context.db.setMethod({ ...row, note: buffer(note) });
  });
}

/** Needs a fresh signature too, or a stolen session token could add a way in that stays. */
export function addPasskey(
  context: Context,
  caller: Caller,
  request: {
    approvedBy: AuthMethod;
    challenge: string;
    signature: string;
    passkey: Omit<ApiPasskey, 'createdAt'>;
  },
  address: string,
): void {
  const { challenge, signature, approvedBy: method, passkey } = request;
  const { userId: accountId, deviceId } = caller;
  checkProof(context, { accountId, deviceId, method, challenge, signature }, address);
  context.db.transaction(() => {
    const credentialId = buffer(passkey.credentialId);
    if (
      context.db.passkeys(accountId).length >= MAX_PASSKEYS ||
      context.db.passkeyExists(passkey.methodId, credentialId)
    )
      throw new Refusal('invalid_request');
    context.db.addPasskey({
      userId: accountId,
      methodId: passkey.methodId,
      credentialId,
      name: passkey.name,
      authKey: buffer(passkey.authKey),
      wrappedAccountKey: buffer(passkey.wrappedAccountKey),
      createdAt: context.now(),
    });
    context.log(caller.companyId, accountId, 'passkey_added');
  });
}

export function removePasskey(context: Context, caller: Caller, methodId: string): void {
  context.db.transaction(() => {
    if (!context.db.removePasskey(caller.userId, methodId)) throw new Refusal('not_found');
    context.log(caller.companyId, caller.userId, 'passkey_removed');
  });
}
