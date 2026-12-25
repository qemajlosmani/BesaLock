import {
  decodeSetupCode,
  encodeSetupCode,
  idFrom,
  nextCompanyRecord,
  signCompanyRecord,
  signVaultRecord,
  type ApiEntry,
  type EntryHead,
  type SyncResponse,
} from '@besalock/core';
import {
  fromBase64Url,
  newId,
  newRootSeed,
  newUserSecrets,
  passkeyPrfInput,
  publicKeysOf,
  randomBytes,
  recordHash,
  toBase64Url,
} from '@besalock/crypto';
import { beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { forgerFrom } from './forger.ts';
import {
  addPerson,
  entryOf,
  foundCompany,
  login,
  LyingServer,
  must,
  passwordOf,
  PASSPHRASE,
  TestDevice,
  type Json,
} from './lying-server.ts';

const server = new LyingServer();
/** Has seen everything up to now. Every test works with a copy of it. */
let anna: TestDevice;
let ben: Awaited<ReturnType<typeof addPerson>>;
let kit: Awaited<ReturnType<typeof foundCompany>>['kit'];
let office: string;
let own: string;
let first: string;
let second: string;

const flip = (text: string): string => {
  const at = Math.floor(text.length / 2);
  return text.slice(0, at) + (text[at] === 'A' ? 'B' : 'A') + text.slice(at + 1);
};
const headOf = (entry: ApiEntry): EntryHead => ({
  version: entry.version,
  hash: recordHash(
    'entry',
    fromBase64Url(entry.record) ?? new Uint8Array(),
    fromBase64Url(entry.signature) ?? new Uint8Array(),
  ),
  deleted: entry.content === null,
});
const vaultIn = (answer: SyncResponse, id = office) => {
  const vault = answer.vaults.find((v) => v.vaultId === id);
  if (vault === undefined) throw new Error('vault missing');
  return vault;
};
const entryIn = (answer: SyncResponse, id: string, vaultId = office) => {
  const entry = vaultIn(answer, vaultId).entries.find((e) => e.entryId === id);
  if (entry === undefined) throw new Error('entry missing');
  return entry;
};
/** What the real server says about everything. */
async function honest(): Promise<SyncResponse> {
  let all: SyncResponse | undefined;
  const probe = await TestDevice.start(server);
  const { lie } = server;
  server.lieInSync((answer) => {
    all ??= structuredClone(answer);
  });
  must(await probe.client.addDevice({ ...kit, passphrase: PASSPHRASE, deviceName: 'Probe' }));
  server.lie = lie;
  if (all === undefined) throw new Error('no answer');
  return all;
}
let truth: SyncResponse;

const titles = (device: TestDevice) =>
  device.client
    .state()
    .entries.map((e) => e.content.title)
    .sort();

/** The device must keep all it had, and say why. */
async function refuses(device: TestDevice, reason: string): Promise<void> {
  const before = titles(device);
  expect(await device.client.sync()).toMatchObject({ ok: false, reason });
  expect(device.client.state().warnings.map((w) => w.code)).toContain(reason);
  expect(device.client.state().status).toBe('unlocked');
  expect(titles(device)).toEqual(before);
}

beforeAll(async () => {
  ({ anna, kit } = await foundCompany(server));
  own = anna.client.state().vaults[0]?.id ?? '';
  ben = await addPerson(server, anna);
  office = must(await anna.client.createVault('Office'));
  first = must(await anna.client.saveEntry(office, null, login('First', 'pw-1')));
  second = must(await anna.client.saveEntry(office, null, login('Second', 'pw-2')));
  must(await anna.client.saveEntry(own, null, login('Mine', 'pw-3')));
  must(await anna.client.setMember(office, ben.id, 'editor'));
  must(await ben.device.client.sync());
  truth = await honest();
});
beforeEach(() => {
  server.lie = null;
  server.intercept = null;
});

/** Pretends that everything is new again, then changes it. */
const replayAll = (change: (answer: SyncResponse) => void): void => {
  server.lieInSync((answer) => {
    const { cursor } = answer;
    Object.assign(answer, structuredClone(truth), { cursor });
    change(answer);
  });
};

describe('phase 1: entries and sign-in', () => {
  test('the unchanged replay is accepted, so the tests below fail for their own reason', async () => {
    replayAll(() => undefined);
    must(await (await anna.copy()).client.sync());
  });
  test('A01 one changed byte in any sealed box', async () => {
    const changes: ((answer: SyncResponse) => void)[] = [
      (a) => (entryIn(a, first).content = flip(entryIn(a, first).content ?? '')),
      (a) => (entryIn(a, first).wrappedKey = flip(entryIn(a, first).wrappedKey ?? '')),
      (a) => (entryIn(a, first).signature = flip(entryIn(a, first).signature)),
      (a) => (vaultIn(a).info.box = flip(vaultIn(a).info.box)),
    ];
    for (const change of changes) {
      replayAll(change);
      await refuses(await anna.copy(), 'tampered');
    }
  });
  test('A02 entry A when B was asked for', async () => {
    replayAll((a) => Object.assign(entryIn(a, first), entryIn(a, second), { entryId: first }));
    await refuses(await anna.copy(), 'tampered');
  });
  test('A03 an entry from another vault', async () => {
    replayAll((a) => {
      const foreign = vaultIn(a, own).entries[0];
      if (foreign === undefined) throw new Error('entry missing');
      vaultIn(a).entries.push(foreign);
      vaultIn(a).versions[foreign.entryId] = 1;
    });
    await refuses(await anna.copy(), 'tampered');
  });
  test('A04 an older version', async () => {
    const writer = await anna.copy();
    const base = entryOf(writer.client, second)?.content;
    if (base === undefined) throw new Error('entry missing');
    must(await writer.client.saveEntry(office, { id: second, base }, { ...base, title: 'Newer' }));
    replayAll(() => undefined);
    await refuses(await writer.copy(), 'rolled_back');
    // Also when the number is right but the old entry is delivered.
    replayAll((a) => (vaultIn(a).versions[second] = 2));
    await refuses(await writer.copy(), 'rolled_back');
    // Announced as version 2, delivered as version 1, to a device that knows only version 1.
    await refuses(await anna.copy(), 'entry_missing');
    server.lie = null;
    must(await anna.client.sync());
    truth = await honest();
  });
  test('A05 two different entries with the same version', async () => {
    const forger = forgerFrom(ben.device, office);
    const other = forger.entry(first, login('Other story', 'x'));
    replayAll((a) => Object.assign(entryIn(a, first), other));
    await refuses(await anna.copy(), 'tampered');
  });
  test('A06 a deleted entry comes back', async () => {
    const device = await anna.copy();
    const id = must(await device.client.saveEntry(office, null, login('Deleted', 'x')));
    const before = await honest();
    must(await device.client.deleteEntry(office, id));
    const after = await honest();
    const back = (change: (a: SyncResponse) => void) => {
      server.lieInSync((a) => {
        Object.assign(a, structuredClone(after), { cursor: a.cursor });
        change(a);
      });
    };
    back((a) => {
      Object.assign(entryIn(a, id), entryIn(before, id));
      vaultIn(a).versions[id] = 1;
    });
    await refuses(await device.copy(), 'rolled_back');
    // Even a member cannot continue a deleted entry.
    const forged = forgerFrom(ben.device, office).entry(
      id,
      login('Undead', 'x'),
      headOf(entryIn(after, id)),
    );
    back((a) => {
      Object.assign(entryIn(a, id), forged);
      vaultIn(a).versions[id] = 3;
    });
    await refuses(await device.copy(), 'tampered');
    server.lie = null;
    must(await anna.client.sync());
    truth = await honest();
  });
  test('A07 a known entry or vault is dropped', async () => {
    server.lieInSync((a) => {
      const versions = Object.entries(vaultIn(a).versions);
      vaultIn(a).versions = Object.fromEntries(versions.filter(([id]) => id !== first));
    });
    await refuses(await anna.copy(), 'entry_missing');
    server.lieInSync((a) => (a.vaults = a.vaults.filter((v) => v.vaultId !== office)));
    await refuses(await anna.copy(), 'entry_missing');
    // An own write counts as seen at once.
    const device = await anna.copy();
    server.lieInSync((a) => {
      const vault = vaultIn(a);
      vault.entries = vault.entries.filter((e) => e.entryId in vaultIn(truth).versions);
      vault.versions = Object.fromEntries(
        Object.entries(vault.versions).filter(([id]) => id in vaultIn(truth).versions),
      );
    });
    const id = must(await device.client.saveEntry(office, null, login('Dropped', 'x')));
    expect(device.client.state().warnings).toContainEqual({
      code: 'entry_missing',
      vaultId: office,
      entryId: id,
    });
    expect(passwordOf(entryOf(device.client, id)?.content)).toBe('x');
    server.lie = null;
    must(await device.client.deleteEntry(office, id));
    must(await anna.client.sync());
    truth = await honest();
  });
  test('A07 an entry is announced but not delivered', async () => {
    server.lieInSync((a) => (vaultIn(a).versions[idFrom(newId())] = 1));
    await refuses(await anna.copy(), 'entry_missing');
  });
  test('A08 an unknown format number', async () => {
    const asFormat2 = (text: string) => {
      const data = fromBase64Url(text) ?? new Uint8Array();
      data[0] = 2;
      return toBase64Url(data);
    };
    const parts = ['content', 'wrappedKey', 'record'] as const;
    for (const part of parts) {
      replayAll((a) => (entryIn(a, first)[part] = asFormat2(entryIn(a, first)[part] ?? '')));
      await refuses(await anna.copy(), 'tampered');
    }
  });
  test('A09 weaker Argon2id values from the server', async () => {
    const device = await TestDevice.start(server);
    server.lie = (path, answer) =>
      path === '/v1/auth/session'
        ? { ...answer, keys: { ...(answer['keys'] as Json), argon2: { m: 8, t: 1 } } }
        : undefined;
    const input = { ...kit, passphrase: PASSPHRASE, deviceName: 'Test' };
    expect(await device.client.addDevice(input)).toEqual({ ok: false, reason: 'invalid_answer' });
    expect(device.storage.text).toBeNull();
  });
  test('A11 a false server passes a challenge of the real one on', async () => {
    const evil = 'https://evil.example';
    const relay = new LyingServer(server.real);
    const relayed: typeof fetch = (input, init) =>
      relay.fetch(String(input as string).replace(evil, server.real.origin), init);
    const device = await TestDevice.start({
      real: server.real,
      fetch: relayed,
    } as unknown as LyingServer);
    const code = decodeSetupCode(kit.setupCode);
    if (code === undefined) throw new Error('code');
    const setupCode = encodeSetupCode({ ...code, server: evil });
    const input = { setupCode, passphrase: PASSPHRASE, deviceName: 'Test' };
    expect(await device.client.addDevice(input)).toEqual({
      ok: false,
      reason: 'wrong_credentials',
    });
    expect(relay.sent).toContain('/v1/auth/session');
  });
});

describe('phase 2: teams', () => {
  const forgedUser = (state: Parameters<typeof nextCompanyRecord>[0]) => {
    const keys = publicKeysOf(newUserSecrets());
    const signed = signCompanyRecord(
      nextCompanyRecord(state, {
        action: 'add',
        userId: idFrom(newId()),
        role: 'member',
        signingKey: keys.signing,
        sharingKey: keys.sharing,
        email: 'spy@example.com',
        time: 1,
      }),
      newRootSeed(),
    );
    return { record: toBase64Url(signed.record), signature: toBase64Url(signed.signature) };
  };
  test('A14 a user the owner never approved', async () => {
    const { company } = forgerFrom(anna, office);
    server.lieInSync((a) => a.companyLog.push(forgedUser(company)));
    const device = await anna.copy();
    await refuses(device, 'log_invalid');
    expect(device.client.state().people.map((p) => p.email)).not.toContain('spy@example.com');
  });
  test('A37 another name for the company', async () => {
    const { company } = forgerFrom(anna, office);
    const signed = signCompanyRecord(
      nextCompanyRecord(company, { action: 'name', email: 'Spy AG', time: 1 }),
      newRootSeed(),
    );
    server.lieInSync((a) =>
      a.companyLog.push({
        record: toBase64Url(signed.record),
        signature: toBase64Url(signed.signature),
      }),
    );
    const device = await anna.copy();
    await refuses(device, 'log_invalid');
    expect(device.client.state().account?.company).toBe('Muster GmbH');
  });
  test('A15 a swapped key or email in the answer to an invitation', async () => {
    const link = must(await anna.client.invite('carla@example.com'));
    const carla = await TestDevice.start(server);
    const input = { link, passphrase: PASSPHRASE, vaultName: 'Private', deviceName: 'Test' };
    must(await carla.client.join(input));
    expect(carla.client.state().status).toBe('waiting');
    const list = must(await anna.client.invitations());
    const id = list.find((i) => i.email === 'carla@example.com')?.id ?? '';
    type Invitations = { email: string; answer: Json }[];
    const swaps: ((i: Invitations[number]) => void)[] = [
      (i) => (i.answer['signingKey'] = toBase64Url(randomBytes(32))),
      (i) => (i.answer['sharingKey'] = toBase64Url(randomBytes(1216))),
      (i) => (i.answer['userId'] = idFrom(newId())),
      (i) => (i.email = 'dana@example.com'),
    ];
    for (const swap of swaps) {
      server.lie = (path, answer) => {
        if (path !== '/v1/invitations') return undefined;
        for (const i of answer['invitations'] as Invitations) swap(i);
        return answer;
      };
      expect(await anna.client.confirmInvitation(id)).toEqual({ ok: false, reason: 'tampered' });
    }
    server.lie = null;
    must(await anna.client.confirmInvitation(id));
    truth = await honest();
  });
  test('A16 another company behind the invitation or the setup code', async () => {
    const link = must(await anna.client.invite('erik@example.com'));
    const other = new LyingServer();
    const fake = await foundCompany(other);
    const fakeLog = forgerFrom(fake.anna, fake.anna.client.state().vaults[0]?.id ?? '');
    const log = (JSON.parse(fake.anna.storage.text ?? '') as { cache: { companyLog: Json[] } })
      .cache.companyLog;
    const lies: ((answer: Json) => Json)[] = [
      (a) => ({ ...a, companyLog: log }),
      (a) => ({ ...a, companyLog: log, companyId: fakeLog.company.companyId }),
      (a) => ({ ...a, companyLog: [] }),
    ];
    for (const lie of lies) {
      server.lie = (path, answer) =>
        path.startsWith('/v1/invitations/') ? lie(answer) : undefined;
      const device = await TestDevice.start(server);
      const input = { link, passphrase: PASSPHRASE, vaultName: 'P', deviceName: 'T' };
      expect(await device.client.join(input)).toEqual({ ok: false, reason: 'tampered' });
      expect(device.storage.text).toBeNull();
    }
    // The setup code pins the company as well.
    const code = decodeSetupCode(kit.setupCode);
    if (code === undefined) throw new Error('code');
    server.lie = null;
    const device = await TestDevice.start(server);
    const setupCode = encodeSetupCode({ ...code, pin: randomBytes(16) });
    await device.client.addDevice({ setupCode, passphrase: PASSPHRASE, deviceName: 'T' });
    expect(device.client.state().vaults).toEqual([]);
    expect(device.client.state().warnings).toContainEqual({ code: 'tampered' });
  });
  test('A17 a member adds somebody to a vault', async () => {
    const { state, company, secrets, id } = forgerFrom(ben.device, office);
    // Ben is an editor. He makes himself a manager, together with the server.
    const signed = signVaultRecord(
      state,
      state.vaultId,
      company,
      { id: id as never, key: secrets.signing, time: 1 },
      { action: 'role', subjectId: id as never, role: 'manager', epoch: state.epoch },
      new Map(),
      null,
    );
    const record = {
      record: toBase64Url(signed.record),
      signature: toBase64Url(signed.signature),
      wraps: [],
      snapshot: null,
    };
    server.lieInSync((a) => vaultIn(a).log.push(record));
    await refuses(await anna.copy(), 'log_invalid');
  });
  test('A18 a log is shortened, forked or reordered', async () => {
    server.lieInSync((a) => (a.cursor = 1));
    await refuses(await anna.copy(), 'rolled_back');
    replayAll((a) => (a.companyLog[1] = forgedUser(forgerFrom(anna, office).company)));
    await refuses(await anna.copy(), 'log_invalid');
    replayAll((a) => {
      const [record] = vaultIn(a, own).log;
      if (record !== undefined) vaultIn(a).log[0] = record;
    });
    await refuses(await anna.copy(), 'log_invalid');
    // A new device has nothing to compare with, but still wants a complete chain.
    const fresh = await anna.copy();
    fresh.storage.text = JSON.stringify({
      ...(JSON.parse(fresh.storage.text ?? '') as Json),
      cache: { cursor: 0, companyLog: [], rootWrap: null, vaults: [], ended: [] },
    });
    for (const change of [
      (a: SyncResponse) => a.companyLog.reverse(),
      (a: SyncResponse) => a.companyLog.shift(),
      (a: SyncResponse) => vaultIn(a).log.shift(),
      (a: SyncResponse) => vaultIn(a).log.reverse(),
    ]) {
      replayAll(change);
      const device = await fresh.copy();
      expect(await device.client.sync()).toEqual({ ok: false, reason: 'log_invalid' });
    }
  });
  test('A19 the server hands out a vault key of its own', async () => {
    const fresh = await anna.copy();
    fresh.storage.text = JSON.stringify({
      ...(JSON.parse(fresh.storage.text ?? '') as Json),
      cache: { cursor: 0, companyLog: [], rootWrap: null, vaults: [], ended: [] },
    });
    replayAll((a) => {
      const wrap = vaultIn(a).log[0]?.wraps[0];
      if (wrap !== undefined) wrap.wrapped = toBase64Url(randomBytes(1226));
    });
    const device = await fresh.copy();
    expect(await device.client.sync()).toEqual({ ok: false, reason: 'log_invalid' });
    expect(device.client.state().vaults.map((v) => v.id)).not.toContain(office);
  });
  test('A47 a colleague sends a note that is far too long', async () => {
    const note = {
      ...login('Long', ''),
      type: 'note',
      fields: [],
      notes: 'x'.repeat(100_001),
    };
    const entry = forgerFrom(ben.device, office).entry(idFrom(newId()), note);
    server.lieInSync((a) => {
      vaultIn(a).entries.push(entry);
      vaultIn(a).versions[entry.entryId] = entry.version;
    });
    const device = await anna.copy();
    const before = titles(device);
    await device.client.sync();
    expect(device.client.state().status).toBe('unlocked');
    expect(titles(device)).toEqual(before);
    server.lie = null;
  });
  test('A20 A21 A22 A removed member and a reader cannot write any more', async () => {
    const editor = forgerFrom(ben.device, office);
    const id: string = idFrom(newId());
    const plant = (entry: ApiEntry) => {
      server.lieInSync((a) => {
        vaultIn(a).entries.push(entry);
        vaultIn(a).versions[entry.entryId] = entry.version;
      });
    };
    // While Ben is an editor the same entry is fine.
    plant(editor.entry(id, login('Allowed', 'x')));
    must(await (await anna.copy()).client.sync());
    server.lie = null;

    // A22: as a reader, with the newest log position and with an old one.
    must(await anna.client.setMember(office, ben.id, 'reader'));
    must(await ben.device.client.sync());
    const reader = forgerFrom(ben.device, office);
    plant(reader.entry(id, login('Reader', 'x')));
    await refuses(await anna.copy(), 'tampered');
    plant(editor.entry(id, login('Old position', 'x')));
    await refuses(await anna.copy(), 'tampered');
    server.lie = null;

    // A20: after the removal the next write uses a new key.
    must(await anna.client.removeMember(office, ben.id));
    let epoch: unknown;
    server.intercept = (path, request) => {
      if (path.includes('/entries/')) epoch = request['keyEpoch'];
      return undefined;
    };
    must(await anna.client.saveEntry(office, null, login('After removal', 'x')));
    expect(epoch).toBe(3);

    // A21: Ben signs with a date before his removal.
    plant(editor.entry(id, login('Removed', 'x')));
    await refuses(await anna.copy(), 'tampered');
    truth = await honest().finally(() => (server.lie = null));
  });
  test('A23 a manager is not told that somebody was revoked', async () => {
    server.lie = null;
    const device = await anna.copy();
    must(await anna.client.revokeUser(ben.id));
    must(await anna.client.setMember(office, carlaId(), 'reader'));
    server.lieInSync((a) => (a.companyLog = []));
    await refuses(device, 'log_invalid');
  });
});
const carlaId = () =>
  anna.client.state().people.find((p) => p.email === 'carla@example.com')?.id ?? '';

describe('phase 3: passkeys', { timeout: 30_000 }, () => {
  const prf = randomBytes(32);
  const credentialId = toBase64Url(randomBytes(32));
  let device: TestDevice;
  const locked = async () => {
    const copy = await device.copy();
    await copy.client.lock();
    return copy;
  };
  /** Changes the list of passkeys in every answer that carries it. */
  const lieAbout = (change: (keys: { passkeys: Json[] } & Json) => void): void => {
    server.lie = (path, answer) => {
      if (path !== '/v1/account/keys' && path !== '/v1/auth/session') return undefined;
      const copy = structuredClone(answer);
      change((path === '/v1/account/keys' ? copy : copy['keys']) as never);
      return copy;
    };
  };
  beforeAll(async () => {
    server.lie = null;
    device = await anna.copy();
    must(
      await device.client.addPasskey({ passphrase: PASSPHRASE, name: 'Key', credentialId, prf }),
    );
  });
  const staysOut = async (copy: TestDevice, secret = prf, id = credentialId) => {
    expect((await copy.client.unlockWithPasskey(id, secret)).ok).toBe(false);
    expect(copy.client.state()).toMatchObject({ status: 'locked', entries: [], vaults: [] });
    // The way with the passphrase does not depend on what the server says about passkeys.
    must(await copy.client.unlock(PASSPHRASE));
    await copy.client.lock();
  };

  test('A29 another box, another method ID or a planted passkey', async () => {
    const foreignPrf = randomBytes(32);
    const foreignId = toBase64Url(randomBytes(32));
    const { anna: attacker } = await foundCompany(new LyingServer());
    must(
      await attacker.client.addPasskey({
        passphrase: PASSPHRASE,
        name: 'Foreign',
        credentialId: foreignId,
        prf: foreignPrf,
      }),
    );
    const { keys } = JSON.parse(attacker.storage.text ?? '') as { keys: { passkeys: Json[] } };
    const [foreign] = keys.passkeys;
    if (foreign === undefined) throw new Error('passkey missing');

    lieAbout(({ passkeys }) => {
      for (const p of passkeys) p['wrappedAccountKey'] = flip(String(p['wrappedAccountKey']));
    });
    await staysOut(await locked());
    lieAbout(({ passkeys }) => {
      for (const p of passkeys) p['methodId'] = idFrom(newId());
    });
    await staysOut(await locked());
    // The attacker even knows the secret of the passkey it plants.
    lieAbout((keys) => (keys.passkeys = [{ ...foreign }]));
    const copy = await locked();
    must(await copy.client.unlock(PASSPHRASE));
    await copy.client.lock();
    await staysOut(copy, foreignPrf, foreignId);
  });

  test('A30 a server cannot choose what the passkey is asked for', async () => {
    const honestly = must(await device.client.passkeyRequest());
    lieAbout((keys) => (keys['prfInput'] = toBase64Url(new Uint8Array(32))));
    const copy = await locked();
    must(await copy.client.unlock(PASSPHRASE));
    expect(must(await copy.client.passkeyRequest())).toEqual(honestly);
    const { accountId } = honestly;
    expect(honestly.prfInput).toEqual(passkeyPrfInput(accountId));
  });
});
