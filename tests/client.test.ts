import { emptyContent, MAX_TEXT, replacedMeanwhile } from '@besalock/client';
import { randomBytes, toBase64Url } from '@besalock/crypto';
import { beforeAll, describe, expect, test } from 'vitest';
import {
  addPerson,
  BEN,
  entryOf,
  foundCompany,
  login,
  LyingServer,
  must,
  passwordOf,
  PASSPHRASE,
  TestDevice,
} from './lying-server.ts';

const NEXT = 'harbour-Copper-58-lantern-oak';

describe('one person', () => {
  const server = new LyingServer();
  let anna: TestDevice;
  let kit: Awaited<ReturnType<typeof foundCompany>>['kit'];
  let vaultId: string;
  beforeAll(async () => {
    ({ anna, kit } = await foundCompany(server));
    vaultId = anna.client.state().vaults[0]?.id ?? '';
  });

  test('founds a company and gets a private vault', () => {
    expect(anna.client.state()).toMatchObject({
      status: 'unlocked',
      online: true,
      account: { role: 'owner', company: 'Muster GmbH' },
      vaults: [{ name: 'Private', role: 'manager' }],
      warnings: [],
    });
  });

  test('saves, changes and deletes an entry', async () => {
    const id = must(await anna.client.saveEntry(vaultId, null, login('Mail', 'first-Pw')));
    const base = entryOf(anna.client, id)?.content;
    if (base === undefined) throw new Error('entry missing');
    must(await anna.client.saveEntry(vaultId, { id, base }, { ...base, title: 'Mail 2' }));
    expect(entryOf(anna.client, id)).toMatchObject({ version: 2, content: { title: 'Mail 2' } });
    must(await anna.client.deleteEntry(vaultId, id));
    expect(entryOf(anna.client, id)).toBeUndefined();
  });

  test('locks, and opens again only with the right passphrase', async () => {
    const device = await anna.copy();
    await device.client.lock();
    expect(device.client.state()).toMatchObject({ status: 'locked', entries: [], vaults: [] });
    expect(device.session.text).toBeNull();
    expect(await device.client.unlock('wrong')).toEqual({ ok: false, reason: 'wrong_credentials' });
    must(await device.client.unlock(PASSPHRASE));
    expect(device.client.state().status).toBe('unlocked');
  });

  test('reads without a connection, but does not write', async () => {
    const id = must(await anna.client.saveEntry(vaultId, null, login('Offline', 'pw-Offline')));
    const device = await anna.copy();
    await device.client.lock();
    server.online = false;
    must(await device.client.unlock(PASSPHRASE));
    expect(device.client.state().online).toBe(false);
    expect(passwordOf(entryOf(device.client, id)?.content)).toBe('pw-Offline');
    const saved = await device.client.saveEntry(vaultId, null, login('New', 'x'));
    expect(saved).toEqual({ ok: false, reason: 'offline_read_only' });
    server.online = true;
  });

  test('sets up a second device, which sees the same entries', async () => {
    const second = await TestDevice.start(server);
    const code = { setupCode: kit.setupCode, deviceName: 'Second' };
    expect(await second.client.addDevice({ ...code, passphrase: 'wrong' })).toEqual({
      ok: false,
      reason: 'wrong_credentials',
    });
    must(await second.client.addDevice({ ...code, passphrase: PASSPHRASE }));
    const titles = second.client.state().entries.map((e) => e.content.title);
    expect(titles).toEqual(anna.client.state().entries.map((e) => e.content.title));

    // Signed out from the first device: the second one locks at the next contact.
    const other = must(await anna.client.devices()).find((d) => d.name === 'Second');
    must(await anna.client.signOutDevice(other?.id ?? ''));
    expect(await second.client.sync()).toEqual({ ok: false, reason: 'session_ended' });
    expect(second.client.state().status).toBe('locked');
  });

  test('two devices change the same entry: nothing is lost', async () => {
    const id = must(await anna.client.saveEntry(vaultId, null, login('Shared', 'old-Pw')));
    const second = await anna.copy();
    const base = entryOf(anna.client, id)?.content;
    if (base === undefined) throw new Error('entry missing');
    const withPassword = (value: string) => ({
      ...base,
      fields: base.fields.map((f) => (f.id === 'password' ? { ...f, value } : f)),
    });
    must(await anna.client.saveEntry(vaultId, { id, base }, { ...base, title: 'Renamed' }));
    server.real.clock.now += 1000;
    must(await anna.client.saveEntry(vaultId, { id, base }, withPassword('from-Anna')));
    server.real.clock.now += 1000;
    must(await second.client.saveEntry(vaultId, { id, base }, withPassword('from-Second')));
    const merged = entryOf(second.client, id)?.content;
    expect(merged?.title).toBe('Renamed');
    expect(passwordOf(merged)).toBe('from-Second');
    expect(merged?.history.map((h) => h.value)).toEqual(
      expect.arrayContaining(['old-Pw', 'from-Anna']),
    );
  });

  test('two devices change the same note: both texts are kept', async () => {
    const note = { ...emptyContent('note', 1), title: 'Plan', notes: 'first\ntext' };
    const id = must(await anna.client.saveEntry(vaultId, null, note));
    const second = await anna.copy();
    const base = entryOf(anna.client, id)?.content;
    if (base === undefined) throw new Error('entry missing');
    must(await anna.client.saveEntry(vaultId, { id, base }, { ...base, notes: 'from Anna' }));
    server.real.clock.now += 1000;
    must(await second.client.saveEntry(vaultId, { id, base }, { ...base, notes: 'from Second' }));
    must(await anna.client.sync());
    for (const { client } of [anna, second]) {
      const merged = entryOf(client, id)?.content;
      if (merged === undefined) throw new Error('entry missing');
      expect(merged.notes).toBe('from Second');
      expect(merged.history.map((h) => h.value)).toEqual(
        expect.arrayContaining(['first\ntext', 'from Anna']),
      );
      expect(replacedMeanwhile(base, merged).map((h) => h.value)).toEqual(['from Anna']);
    }
  });

  test('A48 deleted earlier values are gone on every device and do not come back', async () => {
    const note = { ...emptyContent('note', 1), title: 'Codes', notes: 'SECRET-ONE' };
    const id = must(await anna.client.saveEntry(vaultId, null, note));
    const now = (of: TestDevice) => {
      const content = entryOf(of.client, id)?.content;
      if (content === undefined) throw new Error('entry missing');
      return content;
    };
    for (const notes of ['SECRET-TWO', 'three']) {
      server.real.clock.now += 1000;
      const base = now(anna);
      must(await anna.client.saveEntry(vaultId, { id, base }, { ...base, notes }));
    }
    const stale = await anna.copy();
    const base = now(stale);
    const values = (of: TestDevice) => now(of).history.map(({ value }) => value);
    expect(values(stale)).toEqual(['SECRET-ONE', 'SECRET-TWO']);

    // One of them. The device that has not heard of it changes the note meanwhile.
    must(await anna.client.deleteEarlierValues(vaultId, id, now(anna).history[0] ?? null));
    expect(values(anna)).toEqual(['SECRET-TWO']);
    server.real.clock.now += 1000;
    must(await stale.client.saveEntry(vaultId, { id, base }, { ...base, notes: 'four' }));
    must(await anna.client.sync());
    for (const device of [anna, stale]) expect(values(device)).toEqual(['SECRET-TWO', 'three']);

    // All of them, by a device that does not know the newest one yet: that one stays.
    const behind = await anna.copy();
    server.real.clock.now += 1000;
    const newest = now(anna);
    must(await anna.client.saveEntry(vaultId, { id, base: newest }, { ...newest, notes: 'five' }));
    must(await behind.client.deleteEarlierValues(vaultId, id, null));
    must(await anna.client.sync());
    for (const device of [anna, behind]) {
      expect(values(device)).toEqual(['four']);
      expect(now(device).notes).toBe('five');
    }
    server.online = false;
    expect(await anna.client.deleteEarlierValues(vaultId, id, null)).toMatchObject({
      reason: 'offline_read_only',
    });
    server.online = true;
    must(await anna.client.sync());
  });

  test('A47 a note over the limit is not sent, and the largest one arrives whole', async () => {
    const note = { ...emptyContent('note', 1), title: 'Large' };
    let sent = 0;
    server.intercept = () => {
      sent++;
      return undefined;
    };
    const tooLong = { ...note, notes: 'x'.repeat(MAX_TEXT + 1) };
    expect(await anna.client.saveEntry(vaultId, null, tooLong)).toEqual({
      ok: false,
      reason: 'entry_too_large',
    });
    expect(sent).toBe(0);
    server.intercept = null;
    const notes = '好'.repeat(MAX_TEXT);
    const id = must(await anna.client.saveEntry(vaultId, null, { ...note, notes }));
    expect(entryOf((await anna.copy()).client, id)?.content.notes).toBe(notes);
    must(await anna.client.deleteEntry(vaultId, id));
  });

  test('a change to an entry that was deleted elsewhere becomes a new entry', async () => {
    const id = must(await anna.client.saveEntry(vaultId, null, login('Gone', 'pw-Gone')));
    const second = await anna.copy();
    const base = entryOf(second.client, id)?.content;
    if (base === undefined) throw new Error('entry missing');
    must(await anna.client.deleteEntry(vaultId, id));
    const saved = must(
      await second.client.saveEntry(vaultId, { id, base }, { ...base, title: 'Kept' }),
    );
    expect(saved).not.toBe(id);
    expect(entryOf(second.client, saved)?.content.title).toBe('Kept');
  });

  test('changes the passphrase', async () => {
    expect(await anna.client.changePassphrase(PASSPHRASE, 'short')).toEqual({
      ok: false,
      reason: 'weak_passphrase',
    });
    expect(await anna.client.changePassphrase('wrong', NEXT)).toEqual({
      ok: false,
      reason: 'wrong_credentials',
    });
    must(await anna.client.changePassphrase(PASSPHRASE, NEXT));
    const device = await anna.copy();
    await device.client.lock();
    expect((await device.client.unlock(PASSPHRASE)).ok).toBe(false);
    must(await device.client.unlock(NEXT));
  });

  test('gets back in with the recovery key and a new passphrase', async () => {
    const device = await TestDevice.start(server);
    const input = { ...kit, passphrase: PASSPHRASE, deviceName: 'Recovered' };
    must(await device.client.recover(input));
    expect(device.client.state().entries.length).toBeGreaterThan(0);
    await device.client.lock();
    must(await device.client.unlock(PASSPHRASE));
  });

  test('forgets a device completely', async () => {
    const device = await anna.copy();
    must(await device.client.forgetDevice());
    expect(device.client.state().status).toBe('new');
    expect([device.storage.text, device.session.text]).toEqual([null, null]);
  });
});

describe('a team', () => {
  const server = new LyingServer();
  let anna: TestDevice;
  let ben: Awaited<ReturnType<typeof addPerson>>;
  let office: string;
  let entryId: string;
  const roleOfBen = () => ben.device.client.state().vaults.find((v) => v.id === office)?.role;
  beforeAll(async () => {
    ({ anna } = await foundCompany(server));
    ben = await addPerson(server, anna);
    office = must(await anna.client.createVault('Office'));
    entryId = must(await anna.client.saveEntry(office, null, login('Hosting', 'pw-Hosting')));
  });

  test('an invited person waits, is confirmed, and has a private vault nobody else sees', () => {
    expect(ben.device.client.state()).toMatchObject({
      status: 'unlocked',
      vaults: [{ name: 'Private' }],
    });
    const names = anna.client.state().vaults.map((v) => v.name);
    expect(names).toEqual(['Private', 'Office']);
    const codes = [anna, ben.device].map(
      ({ client }) => client.state().people.find((p) => p.email === BEN)?.safetyCode,
    );
    expect(codes[0]).toBe(codes[1]);
  });

  test('a reader reads, an editor writes, a demoted editor no longer writes', async () => {
    const { client } = ben.device;
    must(await anna.client.setMember(office, ben.id, 'reader'));
    must(await client.sync());
    expect(entryOf(client, entryId)).toMatchObject({ editable: false });
    expect(await client.saveEntry(office, null, login('x', 'y'))).toEqual({
      ok: false,
      reason: 'not_allowed',
    });
    must(await anna.client.setMember(office, ben.id, 'editor'));
    must(await client.sync());
    expect(roleOfBen()).toBe('editor');
    must(await client.saveEntry(office, null, login('From Ben', 'pw-Ben')));
    must(await anna.client.sync());
    expect(anna.client.state().entries.map((e) => e.content.title)).toContain('From Ben');
    must(await anna.client.setMember(office, ben.id, 'reader'));
    must(await client.sync());
    expect(roleOfBen()).toBe('reader');
    // The demotion changed the vault key. Everything can still be read.
    expect(passwordOf(entryOf(client, entryId)?.content)).toBe('pw-Hosting');
  });

  test('a removed person loses the vault without a warning, and can come back', async () => {
    const { client } = ben.device;
    must(await anna.client.removeMember(office, ben.id));
    must(await client.sync());
    expect(roleOfBen()).toBeUndefined();
    expect(client.state().warnings).toEqual([]);
    must(await anna.client.setMember(office, ben.id, 'manager'));
    must(await client.sync());
    expect(passwordOf(entryOf(client, entryId)?.content)).toBe('pw-Hosting');
  });

  test('the last manager stays', async () => {
    const [own] = anna.client.state().vaults;
    const me = anna.client.state().account?.id ?? '';
    expect(await anna.client.removeMember(own?.id ?? '', me)).toEqual({
      ok: false,
      reason: 'last_manager',
    });
  });

  test('an owner renames the company, a member cannot; the lock screen knows the name', async () => {
    must(await anna.client.renameCompany('  Muster\nHolding '));
    expect(anna.client.state().account?.company).toBe('Muster Holding');
    must(await ben.device.client.sync());
    expect(ben.device.client.state().account?.company).toBe('Muster Holding');
    expect(await ben.device.client.renameCompany('Ben GmbH')).toEqual({
      ok: false,
      reason: 'not_allowed',
    });
    await ben.device.client.lock();
    expect(ben.device.client.state().account?.company).toBe('Muster Holding');
    must(await ben.device.client.unlock(PASSPHRASE));
  });

  test('a second owner can invite; when they leave, the root key changes', async () => {
    must(await anna.client.setUserRole(ben.id, 'owner'));
    must(await ben.device.client.sync());
    must(await ben.device.client.invite('carla@example.com'));
    // Removing an owner: new root key, revoked, and out of every vault with a new key.
    must(await anna.client.revokeUser(ben.id));
    const vault = anna.client.state().vaults.find((v) => v.id === office);
    expect(vault?.members).toHaveLength(1);
    expect(anna.client.state().people.find((p) => p.id === ben.id)?.revoked).toBe(true);
    expect(await ben.device.client.sync()).toEqual({ ok: false, reason: 'session_ended' });
    expect((await ben.device.client.unlock(PASSPHRASE)).ok).toBe(false);
    must(await anna.client.invite('dana@example.com'));
    expect(anna.client.state().warnings).toEqual([]);
  });

  test('the server never receives a secret or readable content', async () => {
    const saved = [anna.storage.text ?? '', server.sent];
    const { setupCode } = { setupCode: must(await anna.client.setupCode()) };
    const secretKey = (JSON.parse(anna.storage.text ?? '{}') as { secretKey: string }).secretKey;
    expect(secretKey).toHaveLength(22);
    for (const secret of [PASSPHRASE, 'pw-Hosting', 'Hosting', 'hosting.example', 'Office'])
      for (const text of saved) expect(text).not.toContain(secret);
    expect(server.sent).not.toContain(secretKey);
    expect(server.sent).not.toContain(setupCode);
    expect(server.sent).not.toContain(anna.session.text);
    expect(anna.storage.text).not.toContain(anna.session.text);
  });
});

describe('unlocking with a passkey', { timeout: 30_000 }, () => {
  const server = new LyingServer();
  const prf = randomBytes(32);
  const credentialId = toBase64Url(randomBytes(40));
  let anna: TestDevice;
  let other: TestDevice;
  beforeAll(async () => {
    const founded = await foundCompany(server);
    anna = founded.anna;
    other = await TestDevice.start(server);
    const { setupCode } = founded.kit;
    must(await other.client.addDevice({ setupCode, passphrase: PASSPHRASE, deviceName: 'Two' }));
    const wrong = { passphrase: 'wrong', name: 'Key', credentialId, prf };
    expect(await anna.client.checkPassphrase('wrong')).toEqual({
      ok: false,
      reason: 'wrong_credentials',
    });
    expect((await anna.client.addPasskey(wrong)).ok).toBe(false);
    must(await anna.client.addPasskey({ ...wrong, passphrase: PASSPHRASE }));
  });

  test('opens the account, also without a connection', async () => {
    const device = await anna.copy();
    await device.client.lock();
    expect(device.client.state().passkeys).toMatchObject([{ name: 'Key', credentialId }]);
    must(await device.client.unlockWithPasskey(credentialId, prf));
    expect(device.client.state()).toMatchObject({ status: 'unlocked', online: true });
    await device.client.lock();
    server.online = false;
    must(await device.client.unlockWithPasskey(credentialId, prf));
    server.online = true;
  });

  test('a device saved before passkeys existed still opens', async () => {
    const device = await anna.copy();
    await device.client.lock();
    const saved = JSON.parse(device.storage.text ?? '') as { keys: { passkeys?: unknown } };
    delete saved.keys.passkeys;
    device.storage.text = JSON.stringify(saved);
    must(await device.client.unlock(PASSPHRASE));
    expect(device.client.state().passkeys).toHaveLength(1);
  });

  test('refuses a wrong secret, a wrong length and an unknown passkey', async () => {
    const device = await anna.copy();
    await device.client.lock();
    const tries = [
      [credentialId, randomBytes(32), 'tampered'],
      [credentialId, new Uint8Array(0), 'passkey_unsupported'],
      [toBase64Url(randomBytes(40)), prf, 'passkey_unknown'],
    ] as const;
    for (const [id, secret, reason] of tries)
      expect(await device.client.unlockWithPasskey(id, secret)).toEqual({ ok: false, reason });
    expect(device.client.state().status).toBe('locked');
    must(await device.client.unlock(PASSPHRASE));
  });

  test('signs in again after the device was signed out', async () => {
    const device = await anna.copy();
    const devices = must(await other.client.devices());
    const id = devices.find((d) => !d.current)?.id ?? '';
    must(await other.client.signOutDevice(id));
    await device.client.lock();
    must(await device.client.unlockWithPasskey(credentialId, prf));
    expect(device.client.state().online).toBe(true);
    anna = device;
  });

  test('is learned by other devices, and a removed one no longer opens them (A32)', async () => {
    await other.client.lock();
    must(await other.client.unlock(PASSPHRASE));
    await other.client.lock();
    must(await other.client.unlockWithPasskey(credentialId, prf));
    await other.client.lock();
    must(await anna.client.removePasskey(anna.client.state().passkeys[0]?.id ?? ''));
    expect(anna.client.state().passkeys).toEqual([]);
    expect(await other.client.unlockWithPasskey(credentialId, prf)).toEqual({
      ok: false,
      reason: 'passkey_unknown',
    });
    expect(other.client.state()).toMatchObject({ status: 'locked', entries: [], passkeys: [] });
    must(await other.client.unlock(PASSPHRASE));
  });

  test('changing the passphrase keeps the passkey, and the server never sees its secret', async () => {
    const id = toBase64Url(randomBytes(40));
    const added = { passphrase: PASSPHRASE, name: 'New', credentialId: id, prf };
    must(await anna.client.addPasskey(added));
    must(await anna.client.changePassphrase(PASSPHRASE, NEXT));
    await anna.client.lock();
    must(await anna.client.unlockWithPasskey(id, prf));
    expect(server.sent).not.toContain(toBase64Url(prf));
    expect(anna.storage.text).not.toContain(toBase64Url(prf));
  });
});
