import * as c from '@besalock/crypto';
import { describe, expect, test } from 'vitest';
import * as core from './index.ts';
import type {
  CompanyState,
  EntryHead,
  SignedVaultRecord,
  UserId,
  VaultId,
  VaultState,
} from './index.ts';

const newId = <T extends core.Id<string>>() => core.idFrom<T>(c.newId());
interface Person {
  id: UserId;
  secrets: c.UserSecrets;
  keys: c.UserPublicKeys;
}
const person = (): Person => {
  const secrets = c.newUserSecrets();
  return { id: newId(), secrets, keys: c.publicKeysOf(secrets) };
};
const must = <T>(value: T | undefined): T => {
  if (value === undefined) throw new Error('refused');
  return value;
};
const [anna, ben, cleo] = [person(), person(), person()];
const root = c.newRootSeed();
const companyId = newId<core.CompanyId>();
const add = (who: Person, role: core.CompanyRole = 'member') =>
  ({
    action: 'add',
    userId: who.id,
    role,
    signingKey: who.keys.signing,
    sharingKey: who.keys.sharing,
    time: 1,
    email: 'x@example.com',
  }) as const;
const foundRecord = (): core.CompanyRecord => ({
  ...add(anna, 'owner'),
  action: 'found',
  companyId,
  seq: 1,
  prevHash: core.ZERO_HASH,
  newRootKey: c.signingPublicKey(root),
});
const found = core.signCompanyRecord(foundRecord(), root);
const start = must(core.applyCompanyRecord(null, found, companyId));
const extend = (
  state: CompanyState,
  change: Parameters<typeof core.nextCompanyRecord>[1],
  key = root,
) =>
  core.applyCompanyRecord(
    state,
    core.signCompanyRecord(core.nextCompanyRecord(state, change), key),
    companyId,
  );
const withBen = must(extend(start, add(ben)));
const company = must(extend(withBen, add(cleo)));

describe('company log', () => {
  test('records are read back exactly', () => {
    expect(core.decodeCompanyRecord(core.encodeCompanyRecord(foundRecord()))).toEqual(
      foundRecord(),
    );
    const bytes = found.record;
    expect(core.decodeCompanyRecord(bytes.subarray(0, -1))).toBeUndefined();
    expect(core.decodeCompanyRecord(Uint8Array.of(...bytes, 0))).toBeUndefined();
    expect(core.decodeCompanyRecord(Uint8Array.of(2, ...bytes.subarray(1)))).toBeUndefined();
  });

  test('A14: only the root key adds users', () => {
    expect(extend(start, add(ben), c.newRootSeed())).toBeUndefined();
    expect(extend(start, add(ben))?.users.size).toBe(2);
  });

  test('A18: gaps, forks and foreign companies are refused', () => {
    const third = core.signCompanyRecord(core.nextCompanyRecord(withBen, add(cleo)), root);
    expect(core.applyCompanyRecord(start, third, companyId)).toBeUndefined();
    const fork = must(extend(start, add(cleo)));
    expect(core.applyCompanyRecord(fork, third, companyId)).toBeUndefined();
    expect(core.applyCompanyRecord(null, third, companyId)).toBeUndefined();
    expect(core.applyCompanyRecord(null, found, newId())).toBeUndefined();
  });

  test('a revoked user is out for good, the last owner stays', () => {
    const without = must(extend(withBen, { action: 'revoke', userId: ben.id, time: 1 }));
    expect(core.activeUser(without, ben.id)).toBeUndefined();
    expect(core.activeUser(without, ben.id, 2)?.id).toBe(ben.id);
    expect(core.activeUser(without, ben.id, 1)).toBeUndefined();
    expect(extend(without, add(ben))).toBeUndefined();
    expect(extend(withBen, { action: 'revoke', userId: anna.id, time: 1 })).toBeUndefined();
    expect(
      extend(withBen, { action: 'role', userId: anna.id, role: 'member', time: 1 }),
    ).toBeUndefined();
  });

  test('A37: only the root key names the company, and only with a readable name', () => {
    const name = (email: string, more = {}) =>
      ({ action: 'name', email, time: 1, ...more }) as const;
    expect(start.name).toBe('');
    const named = must(extend(start, name('Müller & Söhne')));
    expect(named.name).toBe('Müller & Söhne');
    expect(must(extend(named, add(ben))).name).toBe('Müller & Söhne');
    expect(must(extend(named, name('Müller KG'))).name).toBe('Müller KG');
    expect(extend(start, name('Müller KG'), c.newRootSeed())).toBeUndefined();
    for (const bad of ['', ' Müller', 'a\nb', 'a\u202eb', 'a\u200bb', 'x'.repeat(101)])
      expect(extend(start, name(bad))).toBeUndefined();
    expect(extend(start, name('Müller', { userId: anna.id }))).toBeUndefined();
    expect(extend(start, name('Müller', { role: 'owner' }))).toBeUndefined();
    for (const typed of [' Müller\n  KG ', 'a\u202eb', 'x'.repeat(99) + '😀', '  '])
      expect(extend(start, name(core.cleanCompanyName(typed))) === undefined).toBe(
        typed.trim() === '',
      );
    expect(core.cleanCompanyName(' Müller\n  KG ')).toBe('Müller KG');
  });

  test('a new root key replaces the old one', () => {
    const next = c.newRootSeed();
    const state = must(
      extend(start, { action: 'rootKey', newRootKey: c.signingPublicKey(next), time: 1 }),
    );
    expect(extend(state, add(ben), root)).toBeUndefined();
    expect(extend(state, add(ben), next)).toBeDefined();
  });
});

const author = (who: Person) => ({ id: who.id, key: who.secrets.signing, time: 1 });
const wrap = (state: { vaultId: VaultId }, epoch: number, key: c.VaultKey, to: UserId[]) =>
  new Map(
    to.map((id) => [
      id,
      c.wrapVaultKey(
        must(company.users.get(id)).sharingKey,
        { vaultId: core.idBytes(state.vaultId), epoch, recipientId: core.idBytes(id) },
        key,
      ),
    ]),
  );
const vaultId = newId<VaultId>();
const vaultKey = c.newVaultKey();
const createRecord = (by = anna) =>
  core.signVaultRecord(
    null,
    vaultId,
    company,
    author(by),
    { action: 'create', subjectId: by.id, role: 'manager', epoch: 1 },
    wrap({ vaultId }, 1, vaultKey, [by.id]),
    null,
  );
const created = must(core.applyVaultRecord(null, createRecord(), vaultId, company));
type Change = [Exclude<core.VaultAction, 'create'>, UserId | null, core.MemberRole | null];
function change(
  state: VaultState,
  [action, subjectId, role]: Change,
  by = anna,
  snapshot: core.Snapshot = new Map(),
  at: CompanyState = company,
): SignedVaultRecord {
  const plan = must(core.planVaultChange(state, action, subjectId, role));
  const next = plan.epoch !== state.epoch;
  return core.signVaultRecord(
    state,
    vaultId,
    at,
    author(by),
    { action, subjectId, role, epoch: plan.epoch },
    wrap(state, plan.epoch, vaultKey, plan.recipients),
    next ? snapshot : null,
  );
}
const apply = (state: VaultState, record: SignedVaultRecord, at = company) =>
  core.applyVaultRecord(state, record, vaultId, at);
const shared = must(apply(created, change(created, ['add', ben.id, 'editor'])));

describe('vault log', () => {
  test('A17: only a manager adds members', () => {
    expect(shared.members.get(ben.id)).toBe('editor');
    expect(apply(shared, change(shared, ['add', cleo.id, 'reader'], ben))).toBeUndefined();
    const forged = { ...change(shared, ['add', cleo.id, 'reader']), signature: new Uint8Array(64) };
    expect(apply(shared, forged)).toBeUndefined();
  });

  test('A18: records cannot be left out, repeated or moved to another vault', () => {
    const second = change(created, ['add', ben.id, 'editor']);
    expect(core.applyVaultRecord(null, second, vaultId, company)).toBeUndefined();
    expect(apply(shared, second)).toBeUndefined();
    expect(core.applyVaultRecord(null, createRecord(), newId(), company)).toBeUndefined();
  });

  test('A19: wrapped keys belong to the signed record', () => {
    const record = change(created, ['add', ben.id, 'editor']);
    const swapped = { ...record, wraps: wrap({ vaultId }, 1, c.newVaultKey(), [ben.id]) };
    expect(apply(created, swapped)).toBeUndefined();
    expect(apply(created, { ...record, wraps: new Map() })).toBeUndefined();
  });

  test('A20: removing a member needs a new key for everyone who stays', () => {
    const removed = must(apply(shared, change(shared, ['remove', ben.id, null])));
    expect(removed.epoch).toBe(2);
    const plan = { action: 'remove', subjectId: ben.id, role: null } as const;
    const sameEpoch = core.signVaultRecord(
      shared,
      vaultId,
      company,
      author(anna),
      { ...plan, epoch: 1 },
      new Map(),
      null,
    );
    expect(apply(shared, sameEpoch)).toBeUndefined();
    const forgotten = core.signVaultRecord(
      shared,
      vaultId,
      company,
      author(anna),
      { ...plan, epoch: 2 },
      new Map(),
      new Map(),
    );
    expect(apply(shared, forgotten)).toBeUndefined();
  });

  test('losing the right to write also needs a new key', () => {
    const demoted = must(apply(shared, change(shared, ['role', ben.id, 'reader'])));
    expect(demoted.epoch).toBe(2);
    const promoted = must(apply(demoted, change(demoted, ['role', ben.id, 'manager'])));
    expect(promoted.epoch).toBe(2);
  });

  test('the last manager stays', () => {
    expect(core.planVaultChange(shared, 'remove', anna.id, null)).toBeUndefined();
    expect(core.planVaultChange(shared, 'role', anna.id, 'editor')).toBeUndefined();
  });

  test('A23: the author cannot fall back behind the company log', () => {
    const revoked = must(extend(company, { action: 'revoke', userId: ben.id, time: 1 }));
    // Adding a revoked person is refused, removing them is still possible.
    const joined = must(apply(shared, change(shared, ['add', cleo.id, 'manager'])));
    const removal = change(joined, ['remove', ben.id, null], anna, new Map(), revoked);
    const after = must(apply(joined, removal, revoked));
    expect(apply(after, change(after, ['newKey', null, null], cleo), revoked)).toBeUndefined();
    const again = change(after, ['add', ben.id, 'reader'], anna, new Map(), revoked);
    expect(apply(after, again, revoked)).toBeUndefined();
  });
});

const entryId = newId<core.EntryId>();
const box = c.randomBytes(330);
const write = (
  state: VaultState,
  who: Person,
  head?: EntryHead,
  content: Uint8Array | null = box,
) => core.signEntryRecord(state, entryId, head, { id: who.id, key: who.secrets.signing }, content);
const check = (
  signed: core.Signed,
  state: VaultState,
  head?: EntryHead,
  content: Uint8Array | null = box,
) => core.checkEntryRecord(signed, { entryId, box: content, head }, state, company);
const headOf = (
  signed: core.Signed,
  state: VaultState,
  head?: EntryHead,
  content: Uint8Array | null = box,
): EntryHead => {
  const result = check(signed, state, head, content);
  if (!result.ok) throw new Error(result.reason);
  return { version: result.record.version, hash: result.hash, deleted: content === null };
};

describe('entry records', () => {
  const first = write(shared, ben);
  const head1 = headOf(first, shared);
  const second = write(shared, anna, head1);
  const head2 = headOf(second, shared, head1);

  test('have the documented length', () => {
    expect(first.record).toHaveLength(core.ENTRY_RECORD_LENGTH);
  });

  test('A01, A02, A03: content, entry and vault must fit', () => {
    expect(check(first, shared, undefined, c.randomBytes(330))).toEqual({
      ok: false,
      reason: 'tampered',
    });
    const other = core.checkEntryRecord(
      first,
      { entryId: newId(), box, head: undefined },
      shared,
      company,
    );
    expect(other.ok).toBe(false);
    const elsewhere = { ...shared, vaultId: newId<VaultId>() };
    expect(check(first, elsewhere).ok).toBe(false);
  });

  test('A04, A05: older and doubled versions are refused', () => {
    expect(check(first, shared, head2)).toEqual({ ok: false, reason: 'rolled_back' });
    const twin = write(shared, anna, head1, c.randomBytes(330));
    expect(check(twin, shared, head2).ok).toBe(false);
    expect(check(second, shared, { ...head1, hash: c.randomBytes(32) }).ok).toBe(false);
    expect(check(second, shared, head2).ok).toBe(true);
  });

  test('A06: a deleted entry never comes back', () => {
    const gone = headOf(write(shared, anna, head2, null), shared, head2, null);
    expect(check(write(shared, anna, gone), shared, gone).ok).toBe(false);
    expect(check(write(shared, anna, head2, null), shared, head2, box).ok).toBe(false);
  });

  test('A22: readers cannot write', () => {
    const withReader = must(apply(shared, change(shared, ['add', cleo.id, 'reader'])));
    expect(check(write(withReader, cleo), withReader).ok).toBe(false);
  });

  test('A21: after a removal only entries of the signed list keep their old key number', () => {
    const snapshot = new Map([[entryId, { version: 2, hash: head2.hash }]]);
    const removed = must(apply(shared, change(shared, ['remove', ben.id, null], anna, snapshot)));
    expect(check(second, removed, head1).ok).toBe(true);
    // Ben and the server make up entries that look as if they were written before the removal.
    expect(check(write(shared, ben, head2), removed, head2).ok).toBe(false);
    const invented = newId<core.EntryId>();
    const late = core.signEntryRecord(shared, invented, undefined, author(ben), box);
    expect(
      core.checkEntryRecord(late, { entryId: invented, box, head: undefined }, removed, company).ok,
    ).toBe(false);
  });

  test('A22: a demoted editor cannot write with an old log position', () => {
    const snapshot = new Map([[entryId, { version: 2, hash: head2.hash }]]);
    const demoted = must(apply(shared, change(shared, ['role', ben.id, 'reader'], anna, snapshot)));
    expect(check(write(shared, ben, head2), demoted, head2).ok).toBe(false);
  });
});

test('A11: a sign-in signature belongs to one server, account, device and challenge', () => {
  const key = c.asKey<c.AuthSeed>(c.randomBytes(32));
  const parts = {
    origin: 'https://fake.example',
    accountId: newId(),
    deviceId: newId(),
    challenge: c.randomBytes(32),
  };
  const signature = core.signSignIn(parts, key);
  const publicKey = c.signingPublicKey(key);
  expect(core.verifySignIn(parts, publicKey, signature)).toBe(true);
  for (const other of [
    { origin: 'https://vault.example' },
    { accountId: newId() },
    { deviceId: newId() },
    { challenge: c.randomBytes(32) },
  ])
    expect(core.verifySignIn({ ...parts, ...other }, publicKey, signature)).toBe(false);
});
