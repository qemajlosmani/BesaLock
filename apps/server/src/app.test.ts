import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  activityResponse,
  API_VERSION,
  MAX_CONTENT,
  metaResponse,
  putEntryRequest,
  syncResponse,
  type EntryHead,
  type EntryId,
  type SyncResponse,
} from '@besalock/core';
import {
  asKey,
  randomBytes,
  recordHash,
  signingPublicKey,
  toBase64Url as text,
  type AuthSeed,
} from '@besalock/crypto';
import Sqlite from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { backupTo, rotateBackups } from './backup.ts';
import { Database } from './db/database.ts';
import { MIGRATIONS } from './db/migrations.ts';
import { testServer, type TestServer } from './testing/in-memory.ts';
import {
  addPerson,
  companyChange,
  filler,
  foundCompany,
  founded,
  newTextId,
  Person,
} from './testing/test-person.ts';

let server: TestServer;
beforeEach(() => {
  server = testServer();
});
afterEach(() => {
  server.db.close();
});
const headOf = (signed: { record: Uint8Array; signature: Uint8Array }, version = 1): EntryHead => ({
  version,
  hash: recordHash('entry', signed.record, signed.signature),
  deleted: false,
});
const sync = async (person: Person, since = 0): Promise<SyncResponse> =>
  syncResponse.parse((await person.call('GET', `/sync?since=${since}`)).body);

describe('basics', () => {
  test('GET /v1/meta follows the contract', async () => {
    const response = await server.app.request('/v1/meta');
    expect(metaResponse.safeParse(await response.json()).success).toBe(true);
    expect(response.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
  });
  test('unknown addresses answer with a code', async () => {
    const response = await server.app.request('/nope');
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ code: 'not_found' });
  });
  test('the API description can be generated', async () => {
    const response = await server.app.request('/v1/openapi.json', {
      headers: { 'x-besalock-api': String(API_VERSION) },
    });
    const { paths } = (await response.json()) as { paths: object };
    expect(Object.keys(paths).length).toBeGreaterThan(15);
  });
  test('refuses clients without a version, unknown fields and huge requests', async () => {
    const person = new Person(server);
    expect((await person.call('GET', '/sync', undefined, { 'x-besalock-api': '0' })).code).toBe(
      'client_too_old',
    );
    const extra = { accountId: person.id, passphrase: 'never' };
    expect((await person.call('POST', '/auth/challenge', extra)).code).toBe('invalid_request');
    const huge = { accountId: 'A'.repeat(4_000_000) };
    expect((await person.call('POST', '/auth/challenge', huge)).code).toBe('too_large');
  });
  test('every address with data needs a session', async () => {
    const person = new Person(server);
    for (const path of ['/sync', '/devices', '/account/keys', '/activity', '/invitations'])
      expect((await person.call('GET', path)).code).toBe('not_signed_in');
    person.token = newTextId();
    expect((await person.call('GET', '/sync')).code).toBe('not_signed_in');
    expect(
      (
        await server.app.request('/v1/events', {
          headers: { 'x-besalock-api': String(API_VERSION) },
        })
      ).status,
    ).toBe(401);
  });
});

describe('company', () => {
  test('is founded once per setup code', async () => {
    const wrong = foundCompany(server);
    const bad = { ...wrong.request, serverCode: 'WRONG' };
    expect((await wrong.owner.call('POST', '/companies', bad)).code).toBe('invalid_setup_code');
    await founded(server);
    const second = foundCompany(server);
    expect((await second.owner.call('POST', '/companies', second.request)).code).toBe(
      'invalid_setup_code',
    );
  });
  test('a refused request leaves nothing behind, not even the used code', async () => {
    const { owner, request } = foundCompany(server);
    const broken = { ...request, vault: { ...request.vault, info: { epoch: 2, box: 'AAAA' } } };
    expect((await owner.call('POST', '/companies', broken)).code).toBe('invalid_request');
    expect(server.db.user(owner.id)).toBeUndefined();
    expect((await owner.call('POST', '/companies', request)).status).toBe(200);
  });
  test('invited people see nothing until an owner confirms them', async () => {
    const all = await founded(server);
    const waiting = new Person(server);
    const invitationId: string = newTextId();
    await all.owner.call('POST', '/invitations', { invitationId, email: 'Ben@example.com' });
    const accept = {
      account: waiting.account(),
      signingKey: 'A'.repeat(43),
      sharingKey: Buffer.alloc(1216).toString('base64url'),
      mac: 'A'.repeat(43),
    };
    const path = `/invitations/${invitationId}/accept`;
    const accepted = await waiting.call('POST', path, accept);
    waiting.token = String(accepted.body['token']);
    expect(await sync(waiting)).toMatchObject({ active: false, vaults: [], rootWrap: null });
    // The link works once.
    expect((await new Person(server).call('POST', path, accept)).code).toBe('not_found');
    expect((await waiting.call('GET', '/invitations')).code).toBe('not_allowed');
  });
  test('an invitation ends after seven days', async () => {
    const { owner } = await founded(server);
    const invitationId: string = newTextId();
    await owner.call('POST', '/invitations', { invitationId, email: 'ben@example.com' });
    const guest = new Person(server);
    expect((await guest.call('GET', `/invitations/${invitationId}`)).status).toBe(200);
    server.clock.now += 8 * 24 * 3_600_000;
    expect((await guest.call('GET', `/invitations/${invitationId}`)).code).toBe('not_found');
  });
  test('a member cannot write the company log', async () => {
    const all = await founded(server);
    const { person, company } = await addPerson(all, 'ben@example.com');
    const change = companyChange(
      { company, root: all.root },
      { action: 'role', userId: person.id, role: 'owner', time: 1 },
    );
    const request = { record: change.record, invitationId: null, rootWraps: [] };
    expect((await person.call('POST', '/company/log', request)).code).toBe('not_allowed');
  });
  test('revoking ends every session and blocks signing in', async () => {
    const all = await founded(server);
    const { person, company } = await addPerson(all, 'ben@example.com');
    expect((await sync(person)).active).toBe(true);
    const change = companyChange(
      { company, root: all.root },
      { action: 'revoke', userId: person.id, time: 1 },
    );
    const request = { record: change.record, invitationId: null, rootWraps: [] };
    expect((await all.owner.call('POST', '/company/log', request)).status).toBe(200);
    expect((await person.call('GET', '/sync')).code).toBe('not_signed_in');
    expect((await person.signIn()).answer.code).toBe('wrong_credentials');
  });
});

describe('signing in', () => {
  test('A12 works with the right key and only once per challenge', async () => {
    const { owner } = await founded(server);
    const { request, answer } = await owner.signIn();
    expect(answer.status).toBe(200);
    expect((await owner.call('POST', '/auth/session', request)).code).toBe('wrong_credentials');
  });
  test('refuses another key, another origin and an old challenge', async () => {
    const { owner } = await founded(server);
    expect((await owner.signIn(owner.recovery)).answer.code).toBe('wrong_credentials');
    expect((await owner.signIn(owner.auth, 'https://evil.example')).answer.code).toBe(
      'wrong_credentials',
    );
    const proof = await owner.proof();
    server.clock.now += 61_000;
    const request = {
      accountId: owner.id,
      method: 'passphrase',
      ...proof,
      device: { deviceId: owner.deviceId, name: 'Test' },
    };
    expect((await owner.call('POST', '/auth/session', request)).code).toBe('wrong_credentials');
  });
  test('does not reveal whether an account exists', async () => {
    const nobody = new Person(server);
    expect((await nobody.signIn()).answer.code).toBe('wrong_credentials');
  });
  test('stops guessing, and forgets it after a while', async () => {
    const { owner } = await founded(server);
    for (let i = 0; i < 10; i++) await owner.signIn(owner.recovery);
    expect((await owner.signIn()).answer.code).toBe('too_many_attempts');
    server.clock.now += 16 * 60_000;
    expect((await owner.signIn()).answer.status).toBe(200);
  });
  test('a new passphrase needs a fresh signature and ends other sessions', async () => {
    const { owner } = await founded(server);
    const first = owner.token;
    const other = Object.assign(new Person(server), owner, { deviceId: newTextId<string>() });
    other.token = String((await other.signIn()).answer.body['token']);
    const passphrase = owner.method('passphrase', owner.recovery);
    const bad = { approvedBy: 'passphrase', challenge: 'A'.repeat(43), signature: 'A'.repeat(86) };
    expect((await owner.call('PUT', '/account/passphrase', { ...bad, passphrase })).code).toBe(
      'wrong_credentials',
    );
    const good = { approvedBy: 'passphrase', ...(await owner.proof()), passphrase };
    expect((await owner.call('PUT', '/account/passphrase', good)).status).toBe(200);
    expect((await other.call('GET', '/sync')).code).toBe('not_signed_in');
    expect(owner.token).toBe(first);
    expect((await owner.signIn()).answer.code).toBe('wrong_credentials');
  });
  test('devices are listed and can be signed out', async () => {
    const { owner } = await founded(server);
    const { devices } = (await owner.call('GET', '/devices')).body as { devices: object[] };
    expect(devices).toMatchObject([{ deviceId: owner.deviceId, current: true }]);
    expect((await owner.call('DELETE', `/devices/${owner.deviceId}`)).status).toBe(200);
    expect((await owner.call('GET', '/sync')).code).toBe('not_signed_in');
  });
});

describe('entries', () => {
  test('are stored, synced and protected against outdated writes', async () => {
    const { owner, vault } = await founded(server);
    const before = await sync(owner);
    const id = newTextId<EntryId>();
    const path = `/vaults/${vault.vaultId}/entries/${id}`;
    const first = owner.entry(vault, id);
    expect((await owner.call('PUT', path, first.request)).status).toBe(200);
    const conflict = await owner.call('PUT', path, owner.entry(vault, id).request);
    expect(conflict.status).toBe(409);
    expect(conflict.body).toMatchObject({ code: 'version_conflict', current: { version: 1 } });

    const second = owner.entry(vault, id, headOf(first.signed));
    expect((await owner.call('PUT', path, second.request)).status).toBe(200);
    const after = await sync(owner, before.cursor);
    expect(after.companyLog).toEqual([]);
    expect(after.vaults[0]).toMatchObject({ log: [], versions: { [id]: 2 } });
    expect(after.vaults[0]?.entries).toHaveLength(1);
    expect((await sync(owner, after.cursor)).vaults[0]?.entries).toEqual([]);
  });
  test('are checked with the same rules as in the client', async () => {
    const { owner, vault } = await founded(server);
    const id = newTextId<EntryId>();
    const { request } = owner.entry(vault, id);
    const elsewhere = `/vaults/${vault.vaultId}/entries/${newTextId()}`;
    expect((await owner.call('PUT', elsewhere, request)).code).toBe('invalid_request');
    const path = `/vaults/${vault.vaultId}/entries/${id}`;
    const first = request.content.startsWith('A') ? 'B' : 'A';
    const changed = { ...request, content: first + request.content.slice(1) };
    expect((await owner.call('PUT', path, changed)).code).toBe('invalid_request');
  });
  test('A47 a box over the limit is refused before anything else is looked at', async () => {
    const { owner, vault } = await founded(server);
    const id = newTextId<EntryId>();
    const { request } = owner.entry(vault, id);
    const content = 'A'.repeat(Math.ceil(((MAX_CONTENT + 1) * 4) / 3));
    const path = `/vaults/${vault.vaultId}/entries/${id}`;
    expect((await owner.call('PUT', path, { ...request, content })).code).toBe('invalid_request');
    expect(putEntryRequest.shape.content.safeParse(content).success).toBe(false);
    expect(putEntryRequest.shape.content.safeParse('A'.repeat(content.length - 3)).success).toBe(
      true,
    );
  });
  test('people outside the vault get the same answer as for a vault that does not exist', async () => {
    const all = await founded(server);
    const { person } = await addPerson(all, 'ben@example.com');
    const id = newTextId<EntryId>();
    const { request } = person.entry(all.vault, id);
    for (const vaultId of [all.vault.vaultId, newTextId()])
      expect((await person.call('PUT', `/vaults/${vaultId}/entries/${id}`, request)).code).toBe(
        'not_a_member',
      );
    expect((await sync(person)).vaults).toEqual([]);
  });
});

describe('members', () => {
  test('join with the whole vault, readers cannot write, and leave with a new key', async () => {
    const all = await founded(server);
    const { owner, vault } = all;
    const members = `/vaults/${vault.vaultId}/members`;
    const id = newTextId<EntryId>();
    const entry = owner.entry(vault, id);
    const path = `/vaults/${vault.vaultId}/entries/${id}`;
    await owner.call('PUT', path, entry.request);

    const { person, company } = await addPerson(all, 'ben@example.com');
    const { cursor } = await sync(person);
    const add = owner.changeVault(vault, company, 'add', person.id, 'reader');
    expect((await owner.call('POST', members, add.request)).status).toBe(200);
    if (add.state === undefined) throw new Error('wrong test');
    // New members get everything, although their cursor is newer than the entry.
    const joined = (await sync(person, cursor)).vaults[0];
    expect(joined?.entries).toHaveLength(1);
    expect(joined?.log).toHaveLength(2);

    const head = headOf(entry.signed);
    const write = person.entry(add.state, id, head).request;
    expect((await person.call('PUT', path, write)).code).toBe('not_allowed');
    const promote = person.changeVault(add.state, company, 'role', person.id, 'manager');
    expect((await person.call('POST', members, promote.request)).code).toBe('not_allowed');

    // A key change has to list exactly what the server holds.
    const stale = owner.changeVault(add.state, company, 'remove', person.id, null);
    expect((await owner.call('POST', members, stale.request)).code).toBe('version_conflict');
    const snapshot = new Map([[id, { version: 1, hash: head.hash }]]);
    const remove = owner.changeVault(add.state, company, 'remove', person.id, null, snapshot);
    expect((await owner.call('POST', members, remove.request)).status).toBe(200);
    expect((await sync(person)).vaults).toEqual([]);
    const own = (await sync(owner)).vaults[0];
    expect(own?.info.epoch).toBe(2);
    expect(own?.entries[0]?.keyEpoch).toBe(2);

    // Written with the old key: refused as outdated, so that the client encrypts again.
    const late = owner.entry(add.state, id, head).request;
    expect((await owner.call('PUT', path, late)).code).toBe('version_conflict');
  });
  test('the server survives a restart with the same data', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'besalock-test-'));
    const file = join(folder, 'a.db');
    const first = testServer(file);
    const { owner, vault } = await founded(first);
    first.db.close();
    const second = testServer(file);
    const again = Object.assign(new Person(second), owner, { server: second });
    const id = newTextId<EntryId>();
    const { request } = again.entry(vault, id);
    const path = `/vaults/${vault.vaultId}/entries/${id}`;
    expect((await again.call('PUT', path, request)).status).toBe(200);
    second.db.close();
    rmSync(folder, { recursive: true });
  });
});

describe('activity', () => {
  test('shows owners everything and members only what concerns them', async () => {
    const all = await founded(server);
    const { person } = await addPerson(all, 'ben@example.com');
    const seen = async (who: Person) =>
      activityResponse
        .parse((await who.call('GET', '/activity')).body)
        .activity.map((row) => row.action);
    expect(await seen(all.owner)).toEqual([
      'user_added',
      'invitation_answered',
      'invited',
      'company_created',
      'vault_created',
    ]);
    expect(await seen(person)).toEqual(['invitation_answered']);
  });
});

test('open connections hear about changes', async () => {
  const { owner, vault } = await founded(server);
  const stop = new AbortController();
  const response = await server.app.request('/v1/events', {
    headers: { 'x-besalock-api': String(API_VERSION), authorization: `Bearer ${owner.token}` },
    signal: stop.signal,
  });
  const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader();
  expect((await reader?.read())?.value).toContain('alive');
  const id = newTextId<EntryId>();
  const { request } = owner.entry(vault, id);
  await owner.call('PUT', `/vaults/${vault.vaultId}/entries/${id}`, request);
  expect((await reader?.read())?.value).toContain('changed');
  await reader?.cancel();
  stop.abort();
});

test('the database file and the backup hold no session token, and old backups are deleted', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'besalock-test-'));
  const live = testServer(join(folder, 'live.db'));
  const { owner } = await founded(live);
  await backupTo(live.db, join(folder, 'copy.db'));
  const copy = new Database(join(folder, 'copy.db'));
  expect(copy.user(owner.id)?.email).toBe('owner@example.com');
  copy.close();
  const bytes = readFileSync(join(folder, 'copy.db'));
  expect(bytes.includes(owner.token)).toBe(false);
  expect(bytes.includes(Buffer.from(owner.token, 'base64url'))).toBe(false);
  const backups = join(folder, 'backups');
  for (let day = 0; day < 4; day++) await rotateBackups(live.db, backups, day * 86_400_000, 2);
  expect(readdirSync(backups)).toEqual([
    'besalock-1970-01-03T00-00-00-000Z.db',
    'besalock-1970-01-04T00-00-00-000Z.db',
  ]);
  live.db.close();
  rmSync(folder, { recursive: true });
});

describe('passkeys', () => {
  const passkey = (key: AuthSeed, credentialId = filler(32)) => ({
    methodId: newTextId(),
    authKey: text(signingPublicKey(key)),
    wrappedAccountKey: filler(106),
    credentialId,
    name: 'Laptop',
  });
  const newKey = () => asKey<AuthSeed>(randomBytes(32));

  test('are added with a fresh signature, sign in, and stop working when removed', async () => {
    const { owner } = await founded(server);
    const key = newKey();
    const added = passkey(key);
    const request = { approvedBy: 'passphrase', ...(await owner.proof()), passkey: added };
    expect((await owner.call('POST', '/account/passkeys', request)).status).toBe(200);
    const { body } = await owner.call('GET', '/account/keys');
    expect(body['passkeys']).toMatchObject([added]);

    const signIn = async (proof: { challenge: string; signature: string }) =>
      owner.call('POST', '/auth/session', {
        accountId: owner.id,
        method: 'passkey',
        ...proof,
        device: { deviceId: owner.deviceId, name: 'Test' },
      });
    const proof = await owner.proof(key);
    expect((await signIn(proof)).status).toBe(200);
    expect((await signIn(proof)).code).toBe('wrong_credentials');
    expect((await signIn(await owner.proof(newKey()))).code).toBe('wrong_credentials');
    // The key of the passphrase is not a passkey.
    expect((await signIn(await owner.proof())).code).toBe('wrong_credentials');

    const again = await signIn(await owner.proof(key));
    owner.token = String(again.body['token']);
    const path = `/account/passkeys/${added.methodId}`;
    expect((await owner.call('DELETE', path)).status).toBe(200);
    expect((await owner.call('DELETE', path)).code).toBe('not_found');
    expect((await signIn(await owner.proof(key))).code).toBe('wrong_credentials');
  });

  test('A31: a stolen session cannot add one', async () => {
    const { owner } = await founded(server);
    const key = newKey();
    const add = async (proof: { challenge: string; signature: string }, approvedBy: string) =>
      owner.call('POST', '/account/passkeys', { approvedBy, ...proof, passkey: passkey(key) });
    expect((await add(await owner.proof(key), 'passphrase')).code).toBe('wrong_credentials');
    expect((await add(await owner.proof(key), 'passkey')).code).toBe('invalid_request');
    const used = await owner.proof();
    expect((await add(used, 'passphrase')).status).toBe(200);
    expect((await add(used, 'passphrase')).code).toBe('wrong_credentials');
  });

  test('nobody can touch the passkey of someone else, and there are at most eight', async () => {
    const all = await founded(server);
    const { owner } = all;
    const { person: other } = await addPerson(all, 'ben@example.com');
    const add = async (credentialId?: string) =>
      owner.call('POST', '/account/passkeys', {
        approvedBy: 'passphrase',
        ...(await owner.proof()),
        passkey: passkey(newKey(), credentialId),
      });
    const id = filler(32);
    expect((await add(id)).status).toBe(200);
    expect((await add(id)).code).toBe('invalid_request');
    for (let i = 1; i < 8; i++) expect((await add()).status).toBe(200);
    expect((await add()).code).toBe('invalid_request');
    const { body } = await owner.call('GET', '/account/keys');
    const [first] = body['passkeys'] as { methodId: string }[];
    const refused = await other.call('DELETE', `/account/passkeys/${first?.methodId ?? ''}`);
    expect(refused.code).toBe('not_found');
    expect((await other.call('GET', '/account/keys')).body['passkeys']).toEqual([]);
  });
});

describe('recovery kit', () => {
  const read = async (person: Awaited<ReturnType<typeof founded>>['owner']) =>
    (await person.call('GET', '/account/recovery')).body as {
      recovery: { methodId: string };
      note: string | null;
    };

  test('A49 is replaced only with a fresh signature of the passphrase', async () => {
    const { owner } = await founded(server);
    const { recovery: old, note } = await read(owner);
    expect(note).toBeNull();
    const next = asKey<AuthSeed>(randomBytes(32));
    const request = {
      replaces: old.methodId,
      recovery: owner.method('recovery', next),
      note: filler(330),
    };
    const put = async (approvedBy: string, key?: AuthSeed) =>
      (
        await owner.call('PUT', '/account/recovery', {
          approvedBy,
          ...(await owner.proof(key)),
          ...request,
        })
      ).code;
    const stranger = asKey<AuthSeed>(randomBytes(32));
    expect(await put('passphrase', stranger)).toBe('wrong_credentials');
    expect(await put('passphrase', owner.recovery)).toBe('wrong_credentials');
    expect(await put('recovery', owner.recovery)).toBe('invalid_request');
    expect(await put('passkey', owner.recovery)).toBe('invalid_request');
    expect((await read(owner)).recovery).toEqual(old);
    expect(await put('passphrase')).toBeUndefined();
    expect(await read(owner)).toEqual({ recovery: request.recovery, note: request.note });
    // The second device named the old key, which is gone.
    request.recovery = owner.method('recovery', stranger);
    expect(await put('passphrase')).toBe('version_conflict');
    // The same ID again would look like no change to other devices.
    request.replaces = request.recovery.methodId = (await read(owner)).recovery.methodId;
    expect(await put('passphrase')).toBe('invalid_request');
  });

  test('a note is stored for the present key only, and gives nobody a way in', async () => {
    const { owner } = await founded(server);
    const before = await read(owner);
    const { methodId } = before.recovery;
    const note = filler(330);
    const set = (body: object) => owner.call('PUT', '/account/recovery/note', body);
    expect((await set({ methodId: newTextId(), note })).code).toBe('version_conflict');
    expect((await set({ methodId, note })).status).toBe(200);
    expect(await read(owner)).toEqual({ ...before, note });
  });
});

test('a database of the first version gets the new table and keeps its data', () => {
  const folder = mkdtempSync(join(tmpdir(), 'besalock-'));
  const path = join(folder, 'old.db');
  const old = new Sqlite(path);
  old.exec(MIGRATIONS[0] ?? '');
  old.exec("INSERT INTO settings VALUES ('kept', 'yes')");
  old.pragma('user_version = 1');
  old.close();
  const db = new Database(path);
  expect(db.setting('kept')).toBe('yes');
  expect(db.passkeys('nobody')).toEqual([]);
  db.close();
  rmSync(folder, { recursive: true, force: true });
});
