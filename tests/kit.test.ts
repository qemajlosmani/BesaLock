import type { Result } from '@besalock/client';
import { randomBytes, toBase64Url } from '@besalock/crypto';
import { beforeEach, describe, expect, test } from 'vitest';
import {
  foundCompany,
  LyingServer,
  must,
  PASSPHRASE,
  TestDevice,
  type Json,
} from './lying-server.ts';

const NEXT = 'harbour-Copper-58-lantern-oak';
const PATH = '/v1/account/recovery';

describe('a new recovery kit', { timeout: 60_000 }, () => {
  let server: LyingServer;
  let anna: TestDevice;
  let kit: Awaited<ReturnType<typeof foundCompany>>['kit'];
  beforeEach(async () => {
    server = new LyingServer();
    ({ anna, kit } = await foundCompany(server));
    must(await anna.client.confirmRecoveryKit(kit.recoveryKey.slice(-4)));
  });
  const view = (device = anna) => device.client.state().kit;
  const make = async (device = anna) => must(await device.client.newRecoveryKit(PASSPHRASE));
  const confirm = (made: { recoveryKey: string }, device = anna) =>
    device.client.confirmRecoveryKit(made.recoveryKey.slice(-4));
  const recover = async ({ recoveryKey }: { recoveryKey: string }): Promise<Result> => {
    const device = await TestDevice.start(server);
    const input = { setupCode: kit.setupCode, recoveryKey, deviceName: 'New' };
    return device.client.recover({ ...input, passphrase: NEXT });
  };
  /** Loses the connection when the new kit is sent: before or after the server has heard it. */
  const breakAt = (moment: 'before' | 'after') => {
    server.breaks = (path, method) => (path === PATH && method === 'PUT' ? moment : null);
  };

  test('counts only once it was confirmed, and then the old one is refused', async () => {
    expect(view()).toMatchObject({ status: 'confirmed', notice: null });
    const made = await make();
    expect(made).toMatchObject({ setupCode: kit.setupCode, email: kit.email });
    expect(made.recoveryKey).not.toBe(kit.recoveryKey);
    expect(await anna.client.confirmRecoveryKit('....')).toMatchObject({ reason: 'invalid_code' });
    expect(await recover(made)).toMatchObject({ reason: 'wrong_credentials' });
    server.real.clock.now += 60_000;
    must(await confirm(made));
    expect(view()).toEqual({
      status: 'confirmed',
      confirmedAt: server.real.clock.now,
      notice: null,
    });
    const actions = must(await anna.client.activity()).map(({ action }) => action);
    expect(actions.filter((action) => action === 'recovery_replaced')).toHaveLength(1);
    expect(await recover(kit)).toMatchObject({ reason: 'wrong_credentials' });
    // Signs the other devices out, as always.
    must(await recover(made));
    // Neither the key nor its end was ever sent or stored.
    for (const text of [server.sent, anna.storage.text ?? ''])
      expect(text).not.toContain(made.recoveryKey);
  });

  test('changes nothing when it is dropped or the device is locked', async () => {
    const made = await make();
    must(await anna.client.dropRecoveryKit());
    expect(await confirm(made)).toMatchObject({ reason: 'not_found' });
    const again = await make();
    await anna.client.lock();
    must(await anna.client.unlock(PASSPHRASE));
    expect(await confirm(again)).toMatchObject({ reason: 'not_found' });
    must(await recover(kit));
  });

  test('a kit nobody confirmed is not called confirmed, on no device', async () => {
    const fresh = new LyingServer();
    const { anna: other } = await foundCompany(fresh);
    must(await other.client.sync());
    expect(other.client.state().kit).toEqual({
      status: 'unknown',
      confirmedAt: null,
      notice: null,
    });
  });

  test('confirmed without a connection: the server hears of it later', async () => {
    const own = new LyingServer();
    const { anna: first, kit: shown } = await foundCompany(own);
    own.online = false;
    must(await first.client.confirmRecoveryKit(shown.recoveryKey.slice(-4)));
    expect(first.client.state().kit.status).toBe('confirmed');
    own.online = true;
    must(await first.client.sync());
    const second = await TestDevice.start(own);
    const { setupCode } = shown;
    must(await second.client.addDevice({ setupCode, passphrase: PASSPHRASE, deviceName: 'B' }));
    expect(second.client.state().kit.status).toBe('confirmed');
  });

  test('another device is told, until the person has read it', async () => {
    const other = await anna.copy();
    must(await confirm(await make()));
    must(await other.client.sync());
    expect(view(other)).toMatchObject({ status: 'confirmed', notice: 'replaced' });
    const later = await other.copy();
    expect(view(later).notice).toBe('replaced');
    must(await later.client.dismissKitNotice());
    must(await later.client.sync());
    expect(view(later).notice).toBeNull();
    expect(view().notice).toBeNull();
  });

  test('A49 a stolen session cannot replace the kit without the passphrase', async () => {
    const thief = await anna.copy();
    expect(await thief.client.newRecoveryKit('wrong')).toMatchObject({
      reason: 'wrong_credentials',
    });
    // The request itself, signed with a key of the thief. More about it in the server's tests.
    const made = await make(thief);
    server.change = (path, method, body) =>
      path === PATH && method === 'PUT'
        ? { ...body, signature: toBase64Url(randomBytes(64)) }
        : undefined;
    expect(await confirm(made, thief)).toMatchObject({ reason: 'wrong_credentials' });
    server.change = null;
    must(await recover(kit));
  });

  test('A50 the server keeps or brings back the old recovery key', async () => {
    const old = await server.recoveryOf(anna);
    const made = await make();
    // It says "done" and still shows the old box.
    server.lie = (path) => (path === PATH ? old : undefined);
    server.intercept = (path) => (path === PATH ? {} : undefined);
    expect(await confirm(made)).toMatchObject({ reason: 'kit_unsure' });
    expect(view().status).toBe('astray');
    server.lie = null;
    server.intercept = null;

    // Honest again: the person makes another one, and all is well.
    const second = await make();
    must(await confirm(second));
    expect(view().status).toBe('confirmed');
    // Later the old one comes back, with its old and genuine note.
    server.lie = (path) => (path === PATH ? old : undefined);
    must(await anna.client.sync());
    expect(view()).toMatchObject({ status: 'astray', notice: null });
    server.lie = null;
    must(await anna.client.sync());
    expect(view().status).toBe('confirmed');
  });

  test('A50 the server cannot make up a confirmation or exchange the box under it', async () => {
    const real = await server.recoveryOf(anna);
    const recovery = real['recovery'] as Json;
    const box = toBase64Url(randomBytes(106));
    const answers: [Json, string][] = [
      [{ ...real, recovery: { ...recovery, wrappedAccountKey: box } }, 'astray'],
      [{ ...real, recovery: { ...recovery, methodId: toBase64Url(randomBytes(16)) } }, 'astray'],
      // This device remembers that it was confirmed.
      [{ ...real, note: null }, 'confirmed'],
      [{ ...real, note: toBase64Url(randomBytes(330)) }, 'confirmed'],
    ];
    for (const [answer, status] of answers) {
      server.lie = (path) => (path === PATH ? answer : undefined);
      must(await anna.client.sync());
      expect(view().status).toBe(status);
    }
    // A new device has nothing to compare with. It never says "confirmed" without a real note.
    for (const [answer] of answers) {
      server.lie = (path) => (path === PATH ? answer : undefined);
      const device = await TestDevice.start(server);
      const { setupCode } = kit;
      must(await device.client.addDevice({ setupCode, passphrase: PASSPHRASE, deviceName: 'B' }));
      expect(['unknown', 'astray']).toContain(view(device).status);
    }
    // Neither when the server refuses to answer at all.
    server.lie = (path) => (path === PATH ? { nonsense: true } : undefined);
    const device = await TestDevice.start(server);
    const { setupCode } = kit;
    must(await device.client.addDevice({ setupCode, passphrase: PASSPHRASE, deviceName: 'B' }));
    expect(view(device).status).toBe('unknown');
  });

  test('A51 two devices at the same time: one wins, the other says so', async () => {
    const other = await anna.copy();
    const [mine, theirs] = [await make(), await make(other)];
    must(await confirm(theirs, other));
    expect(await confirm(mine)).toMatchObject({ reason: 'conflict' });
    expect(await confirm(mine)).toMatchObject({ reason: 'not_found' });
    expect(view()).toMatchObject({ status: 'confirmed' });
    expect(await recover(mine)).toMatchObject({ reason: 'wrong_credentials' });
    expect(await recover(kit)).toMatchObject({ reason: 'wrong_credentials' });
    must(await recover(theirs));
  });

  test('the connection breaks before the server has heard it', async () => {
    const made = await make();
    breakAt('before');
    expect(await confirm(made)).toMatchObject({ reason: 'unreachable' });
    expect(view()).toMatchObject({ status: 'confirmed', notice: null });
    server.breaks = null;
    must(await confirm(made));
    must(await recover(made));
  });

  test('the connection breaks after the server has heard it', async () => {
    const made = await make();
    breakAt('after');
    must(await confirm(made));
    expect(view().notice).toBeNull();
    must(await recover(made));
  });

  test.each(['before', 'after'] as const)(
    'no connection at all from then on (%s): both are kept until the server says it',
    async (moment) => {
      const made = await make();
      let gone = false;
      server.breaks = (path, method) => {
        if (gone) return 'before';
        if (path !== PATH || method !== 'PUT') return null;
        gone = true;
        return moment;
      };
      expect(await confirm(made)).toMatchObject({ reason: 'kit_unsure' });
      expect(view().notice).toBe('unsure');
      // The page is closed in between. The device still knows.
      const later = await anna.copy();
      expect(view(later).notice).toBe('unsure');
      server.breaks = null;
      must(await later.client.sync());
      expect(view(later).notice).toBe(moment === 'after' ? 'settled' : 'kept');
      must(await recover(moment === 'after' ? made : kit));
    },
  );
});
