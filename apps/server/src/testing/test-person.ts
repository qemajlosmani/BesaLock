import {
  applyCompanyRecord,
  applyVaultRecord,
  API_VERSION,
  CLIENT_VERSION_HEADER,
  idFrom,
  nextCompanyRecord,
  planVaultChange,
  signCompanyRecord,
  signEntryRecord,
  signSignIn,
  signVaultRecord,
  ZERO_HASH,
  type ApiVaultRecord,
  type CompanyId,
  type CompanyState,
  type EntryHead,
  type EntryId,
  type MemberRole,
  type SignedVaultRecord,
  type Snapshot,
  type UserId,
  type VaultAction,
  type VaultId,
  type VaultState,
} from '@besalock/core';
import {
  asKey,
  fromBase64Url,
  newId,
  newRootSeed,
  newUserSecrets,
  publicKeysOf,
  randomBytes,
  signingPublicKey,
  toBase64Url as text,
  type AuthSeed,
  type RootSeed,
} from '@besalock/crypto';
import type { TestServer } from './in-memory.ts';

export const ORIGIN = 'https://vault.example';
export const filler = (length: number) => text(randomBytes(length));
export const newTextId = <T extends string>() => idFrom(newId()) as unknown as T;
const signedText = (s: { record: Uint8Array; signature: Uint8Array }) => ({
  record: text(s.record),
  signature: text(s.signature),
});
export const apiVaultRecordOf = (s: SignedVaultRecord): ApiVaultRecord => ({
  ...signedText(s),
  wraps: [...s.wraps].map(([recipientId, wrapped]) => ({ recipientId, wrapped: text(wrapped) })),
  snapshot:
    s.snapshot &&
    [...s.snapshot].map(([entryId, e]) => ({ entryId, version: e.version, hash: text(e.hash) })),
});

/**
 * Builds correct requests by hand, without the real client. Boxes are random bytes: the server
 * cannot open them anyway.
 */
export class Person {
  readonly server: TestServer;
  readonly id = newTextId<UserId>();
  readonly deviceId: string = newTextId();
  readonly secrets = newUserSecrets();
  readonly auth = asKey<AuthSeed>(randomBytes(32));
  readonly recovery = asKey<AuthSeed>(randomBytes(32));
  token = '';
  constructor(server: TestServer) {
    this.server = server;
  }

  async call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const response = await this.server.app.request(`/v1${path}`, {
      method,
      headers: {
        [CLIENT_VERSION_HEADER]: String(API_VERSION),
        'content-type': 'application/json',
        ...(this.token === '' ? {} : { authorization: `Bearer ${this.token}` }),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const answer = (await response.json()) as Record<string, unknown>;
    return { status: response.status, body: answer, code: answer['code'] };
  }

  method(method: 'passphrase' | 'recovery', key: AuthSeed) {
    const authKey = text(signingPublicKey(key));
    return { method, methodId: newTextId(), authKey, wrappedAccountKey: filler(106) };
  }
  account() {
    return {
      accountId: this.id,
      secrets: filler(138),
      passphrase: this.method('passphrase', this.auth),
      recovery: this.method('recovery', this.recovery),
      device: { deviceId: this.deviceId, name: 'Test' },
    };
  }

  newVault(company: CompanyState) {
    const vaultId = newTextId<VaultId>();
    const signed = signVaultRecord(
      null,
      vaultId,
      company,
      this.#author(),
      { action: 'create', subjectId: this.id, role: 'manager', epoch: 1 },
      new Map([[this.id, randomBytes(1226)]]),
      null,
    );
    const state = applyVaultRecord(null, signed, vaultId, company);
    if (state === undefined) throw new Error('The test built a wrong record');
    const info = { epoch: 1, box: filler(300) };
    return { state, setup: { vaultId, record: apiVaultRecordOf(signed), info } };
  }
  #author() {
    return { id: this.id, key: this.secrets.signing, time: this.server.clock.now };
  }

  changeVault(
    state: VaultState,
    company: CompanyState,
    action: Exclude<VaultAction, 'create'>,
    subjectId: UserId | null,
    role: MemberRole | null,
    snapshot: Snapshot = new Map(),
  ) {
    const plan = planVaultChange(state, action, subjectId, role);
    if (plan === undefined) throw new Error('The test planned a wrong change');
    const rekey = plan.epoch !== state.epoch;
    const signed = signVaultRecord(
      state,
      state.vaultId,
      company,
      this.#author(),
      { action, subjectId, role, epoch: plan.epoch },
      new Map(plan.recipients.map((id) => [id, randomBytes(1226)])),
      rekey ? snapshot : null,
    );
    const entryKeys = [...snapshot.keys()].map((entryId) => ({ entryId, wrappedKey: filler(106) }));
    return {
      state: applyVaultRecord(state, signed, state.vaultId, company),
      request: {
        record: apiVaultRecordOf(signed),
        rekey: rekey ? { entryKeys, info: filler(300) } : null,
      },
    };
  }

  entry(state: VaultState, entryId: EntryId, head?: EntryHead) {
    const box = randomBytes(300);
    const signed = signEntryRecord(
      state,
      entryId,
      head,
      { id: this.id, key: this.secrets.signing },
      box,
    );
    return {
      signed,
      request: {
        baseVersion: head?.version ?? 0,
        record: signedText(signed),
        keyEpoch: state.epoch,
        wrappedKey: filler(106),
        content: text(box),
      },
    };
  }

  async proof(key = this.auth, origin = ORIGIN) {
    const { body } = await this.call('POST', '/auth/challenge', { accountId: this.id });
    const challenge = fromBase64Url(String(body['challenge'])) ?? new Uint8Array();
    const parts = { origin, accountId: this.id, deviceId: this.deviceId, challenge };
    return { challenge: text(challenge), signature: text(signSignIn(parts, key)) };
  }
  async signIn(key = this.auth, origin = ORIGIN) {
    const request = {
      accountId: this.id,
      method: 'passphrase',
      ...(await this.proof(key, origin)),
      device: { deviceId: this.deviceId, name: 'Test' },
    };
    return { request, answer: await this.call('POST', '/auth/session', request) };
  }
}

export interface Founded {
  owner: Person;
  company: CompanyState;
  root: RootSeed;
  vault: VaultState;
}

export function foundCompany(server: TestServer) {
  const owner = new Person(server);
  const root = newRootSeed();
  const companyId = newTextId<CompanyId>();
  const keys = publicKeysOf(owner.secrets);
  const signed = signCompanyRecord(
    {
      companyId,
      seq: 1,
      prevHash: ZERO_HASH,
      action: 'found',
      userId: owner.id,
      role: 'owner',
      signingKey: keys.signing,
      sharingKey: keys.sharing,
      newRootKey: signingPublicKey(root),
      time: server.clock.now,
      email: 'owner@example.com',
    },
    root,
  );
  const company = applyCompanyRecord(null, signed, companyId);
  if (company === undefined) throw new Error('The test built a wrong record');
  const vault = owner.newVault(company);
  const request = {
    serverCode: server.code,
    companyId,
    account: owner.account(),
    record: signedText(signed),
    name: null,
    rootWrap: filler(1226),
    vault: vault.setup,
  };
  return { owner, company, root, vault: vault.state, request };
}

export async function founded(server: TestServer): Promise<Founded> {
  const { request, ...rest } = foundCompany(server);
  const answer = await rest.owner.call('POST', '/companies', request);
  if (answer.status !== 200) throw new Error(`Founding failed: ${String(answer.code)}`);
  rest.owner.token = String(answer.body['token']);
  return rest;
}

export function companyChange(
  founded: Pick<Founded, 'company' | 'root'>,
  change: Parameters<typeof nextCompanyRecord>[1],
) {
  const signed = signCompanyRecord(nextCompanyRecord(founded.company, change), founded.root);
  return {
    record: signedText(signed),
    state: applyCompanyRecord(founded.company, signed, founded.company.companyId),
  };
}

/** Invites, answers and confirms. Returns the new person and the company after it. */
export async function addPerson(all: Founded, email: string) {
  const { owner, company } = all;
  const person = new Person(owner.server);
  const invitationId: string = newTextId();
  await owner.call('POST', '/invitations', { invitationId, email });
  const keys = publicKeysOf(person.secrets);
  const accepted = await person.call('POST', `/invitations/${invitationId}/accept`, {
    account: person.account(),
    signingKey: text(keys.signing),
    sharingKey: text(keys.sharing),
    mac: filler(32),
  });
  person.token = String(accepted.body['token']);
  const change = companyChange(all, {
    action: 'add',
    userId: person.id,
    role: 'member',
    signingKey: keys.signing,
    sharingKey: keys.sharing,
    email,
    time: 1,
  });
  const request = { record: change.record, invitationId, rootWraps: [] };
  const answer = await owner.call('POST', '/company/log', request);
  if (answer.status !== 200 || change.state === undefined)
    throw new Error(`Adding failed: ${String(answer.code)}`);
  return { person, company: change.state ?? company };
}
