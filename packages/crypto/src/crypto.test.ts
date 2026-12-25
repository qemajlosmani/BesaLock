import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { BOX_TYPES, openBox, sealBox } from './box.ts';
import { fromBase64Url, toBase64Url } from './bytes.ts';
import * as c from './index.ts';
import { pad, unpad } from './vault.ts';

const bytes = (length: number) => fc.uint8Array({ minLength: length, maxLength: length });
const id = () => c.newId();
const flip = (box: Uint8Array, at: number) => {
  const copy = box.slice();
  copy[at] = (copy[at] ?? 0) ^ 1;
  return copy;
};

describe('sealed box', () => {
  test('opens to what was sealed', async () => {
    await fc.assert(
      fc.property(
        bytes(32),
        bytes(24),
        fc.uint8Array(),
        fc.uint8Array(),
        (key, nonce, ctx, text) => {
          const box = sealBox(BOX_TYPES.entryContent, key, ctx, text, nonce);
          expect(box).toHaveLength(text.length + c.BOX_OVERHEAD);
          expect(openBox(BOX_TYPES.entryContent, key, ctx, box)).toEqual(text);
        },
      ),
    );
  });

  test('A01: a change of any single byte is refused', () => {
    const key = c.randomBytes(32);
    const context = c.randomBytes(40);
    const box = sealBox(BOX_TYPES.entryKey, key, context, c.randomBytes(32), c.randomBytes(24));
    for (let at = 0; at < box.length; at++)
      expect(openBox(BOX_TYPES.entryKey, key, context, flip(box, at))).toBeUndefined();
    for (let length = 0; length < box.length; length++)
      expect(openBox(BOX_TYPES.entryKey, key, context, box.subarray(0, length))).toBeUndefined();
    expect(openBox(BOX_TYPES.entryKey, key, flip(context, 0), box)).toBeUndefined();
    expect(openBox(BOX_TYPES.entryKey, flip(key, 0), context, box)).toBeUndefined();
  });

  test('A08: other format numbers and types are refused', () => {
    const key = c.randomBytes(32);
    const box = sealBox(BOX_TYPES.entryKey, key, id(), c.randomBytes(32), c.randomBytes(24));
    for (let value = 0; value < 256; value++) {
      if (value === 1) continue;
      const changed = box.slice();
      changed[0] = value;
      expect(openBox(BOX_TYPES.entryKey, key, id(), changed)).toBeUndefined();
    }
    expect(openBox(BOX_TYPES.accountKey, key, id(), box)).toBeUndefined();
  });

  test('A10: the commitment ties a box to one key', () => {
    // With the commitment of another key the box is refused before it is decrypted.
    const [one, two] = [c.randomBytes(32), c.randomBytes(32)];
    const [context, nonce] = [id(), c.randomBytes(24)];
    const first = sealBox(BOX_TYPES.entryContent, one, context, new Uint8Array(5), nonce);
    const second = sealBox(BOX_TYPES.entryContent, two, context, new Uint8Array(5), nonce);
    const mixed = first.slice();
    mixed.set(second.subarray(26, 58), 26);
    expect(openBox(BOX_TYPES.entryContent, one, context, mixed)).toBeUndefined();
    expect(openBox(BOX_TYPES.entryContent, two, context, mixed)).toBeUndefined();
  });
});

describe('entries', () => {
  test('A02, A03: an entry only opens under its own vault, ID and version', () => {
    const key = c.newEntryKey();
    const vaultKey = c.newVaultKey();
    const ref = { vaultId: id(), entryId: id(), version: 3 };
    const box = c.sealEntry(key, ref, c.utf8ToBytes('hello'));
    const wrapped = c.wrapEntryKey(vaultKey, ref, 1, key);
    expect(c.openEntry(key, ref, box)).toEqual(c.utf8ToBytes('hello'));
    expect(c.unwrapEntryKey(vaultKey, ref, 1, wrapped)).toEqual(key);
    for (const other of [
      { ...ref, vaultId: id() },
      { ...ref, entryId: id() },
      { ...ref, version: 2 },
    ]) {
      expect(c.openEntry(key, other, box)).toBeUndefined();
      expect(c.unwrapEntryKey(vaultKey, other, 1, wrapped)).toBeUndefined();
    }
    expect(c.unwrapEntryKey(vaultKey, ref, 2, wrapped)).toBeUndefined();
  });

  test('sizes come in steps of 256 bytes and the smallest box has 330', async () => {
    await fc.assert(
      fc.property(fc.uint8Array({ maxLength: 2000 }), (content) => {
        const padded = pad(content);
        expect(padded.length % 256).toBe(0);
        expect(padded.length - content.length).toBeLessThan(260);
        expect(unpad(padded)).toEqual(content);
      }),
    );
    const ref = { vaultId: id(), entryId: id(), version: 1 };
    expect(c.sealEntry(c.newEntryKey(), ref, new Uint8Array(1))).toHaveLength(330);
  });

  test('wrong padding is refused', () => {
    const padded = pad(c.utf8ToBytes('hello'));
    expect(unpad(flip(padded, 255))).toBeUndefined();
    expect(unpad(padded.subarray(0, 255))).toBeUndefined();
    const extra = new Uint8Array(512);
    extra.set(padded);
    expect(unpad(extra)).toBeUndefined();
    expect(unpad(new Uint8Array(0))).toBeUndefined();
  });

  test('the vault name is bound to vault and key number', () => {
    const [key, vaultId] = [c.newVaultKey(), id()];
    const box = c.sealVaultInfo(key, vaultId, 1, c.utf8ToBytes('Office'));
    expect(c.openVaultInfo(key, vaultId, 1, box)).toEqual(c.utf8ToBytes('Office'));
    expect(c.openVaultInfo(key, vaultId, 2, box)).toBeUndefined();
    expect(c.openVaultInfo(key, id(), 1, box)).toBeUndefined();
  });
});

describe('unlocking', () => {
  test('every part matters, and spelling variants of a passphrase agree', () => {
    const [secretKey, accountId] = [c.newSecretKey(), id()];
    const base = c.unlockWithPassphrase('Käse und Brot', secretKey, accountId);
    expect(c.unlockWithPassphrase('Ka\u0308se und Brot', secretKey, accountId)).toEqual(base);
    expect(base.unlock).not.toEqual(base.auth);
    expect(c.unlockWithPassphrase('Käse und Brot', c.newSecretKey(), accountId)).not.toEqual(base);
    expect(c.unlockWithPassphrase('Kase und Brot', secretKey, accountId)).not.toEqual(base);
  });

  test('an account key only opens for its account and method', () => {
    const accountId = id();
    const { unlock } = c.unlockWithRecoveryKey(c.newRecoveryKey(), accountId);
    const ref = { accountId, method: 'recovery', methodId: id() } as const;
    const key = c.newAccountKey();
    const box = c.wrapAccountKey(unlock, ref, key);
    expect(c.unwrapAccountKey(unlock, ref, box)).toEqual(key);
    expect(c.unwrapAccountKey(unlock, { ...ref, method: 'passphrase' }, box)).toBeUndefined();
    expect(c.unwrapAccountKey(unlock, { ...ref, methodId: id() }, box)).toBeUndefined();
    expect(c.unwrapAccountKey(unlock, { ...ref, accountId: id() }, box)).toBeUndefined();
  });

  test('user secrets are bound to the account', () => {
    const [key, accountId, secrets] = [c.newAccountKey(), id(), c.newUserSecrets()];
    const box = c.sealUserSecrets(key, accountId, secrets);
    expect(c.openUserSecrets(key, accountId, box)).toEqual(secrets);
    expect(c.openUserSecrets(key, id(), box)).toBeUndefined();
  });
});

describe('sharing', () => {
  const secrets = c.newUserSecrets();
  const { sharing } = c.publicKeysOf(secrets);

  test('a wrapped key opens only for its recipient, vault and key number', () => {
    const ref = { vaultId: id(), epoch: 1, recipientId: id() };
    const key = c.newVaultKey();
    const wrapped = c.wrapVaultKey(sharing, ref, key);
    expect(sharing).toHaveLength(c.SHARING_KEY_LENGTH);
    expect(wrapped).toHaveLength(c.WRAPPED_KEY_LENGTH);
    expect(c.unwrapVaultKey(secrets.sharing, ref, wrapped)).toEqual(key);
    expect(c.unwrapVaultKey(c.newUserSecrets().sharing, ref, wrapped)).toBeUndefined();
    expect(c.unwrapVaultKey(secrets.sharing, { ...ref, epoch: 2 }, wrapped)).toBeUndefined();
    expect(c.unwrapVaultKey(secrets.sharing, { ...ref, vaultId: id() }, wrapped)).toBeUndefined();
    for (const at of [0, 1087, 1088, 1119, 1120, 1121, 1225])
      expect(c.unwrapVaultKey(secrets.sharing, ref, flip(wrapped, at))).toBeUndefined();
  });

  test('a root key cannot be passed off as a vault key', () => {
    const ref = { companyId: id(), ownerId: id() };
    const key = c.newRootSeed();
    const wrapped = c.wrapRootKey(sharing, ref, key);
    expect(c.unwrapRootKey(secrets.sharing, ref, wrapped)).toEqual(key);
    expect(c.unwrapRootKey(secrets.sharing, { ...ref, ownerId: id() }, wrapped)).toBeUndefined();
    const asVault = { vaultId: ref.companyId, epoch: 1, recipientId: ref.ownerId };
    expect(c.unwrapVaultKey(secrets.sharing, asVault, wrapped)).toBeUndefined();
  });
});

describe('signatures', () => {
  const { signing } = c.newUserSecrets();
  const publicKey = c.signingPublicKey(signing);
  const record = c.utf8ToBytes('record');

  test('A13: a signature is valid for one purpose only', () => {
    const signature = c.sign('entry', signing, record);
    expect(c.verify('entry', publicKey, record, signature)).toBe(true);
    for (const purpose of ['auth', 'companyLog', 'vaultLog'] as const)
      expect(c.verify(purpose, publicKey, record, signature)).toBe(false);
  });

  test('changed records, keys and signatures are refused without an exception', () => {
    const signature = c.sign('entry', signing, record);
    expect(c.verify('entry', publicKey, flip(record, 0), signature)).toBe(false);
    for (let at = 0; at < 64; at++)
      expect(c.verify('entry', publicKey, record, flip(signature, at))).toBe(false);
    expect(c.verify('entry', new Uint8Array(32), record, signature)).toBe(false);
    expect(c.verify('entry', publicKey, record, new Uint8Array(63))).toBe(false);
  });

  test('A15: an invitation answer with swapped keys is refused', () => {
    const [secret, invitationId] = [c.randomBytes(16), id()];
    const answer = { userId: id(), signingKey: publicKey, sharingKey: c.randomBytes(1216) };
    const mac = c.invitationMac(secret, invitationId, answer);
    expect(c.checkInvitationMac(secret, invitationId, answer, mac)).toBe(true);
    const swapped = { ...answer, signingKey: c.randomBytes(32) };
    expect(c.checkInvitationMac(secret, invitationId, swapped, mac)).toBe(false);
    expect(c.checkInvitationMac(c.randomBytes(16), invitationId, answer, mac)).toBe(false);
  });
});

test('Base64url has one spelling per value', async () => {
  await fc.assert(
    fc.property(fc.uint8Array(), (value) => {
      expect(fromBase64Url(toBase64Url(value))).toEqual(value);
    }),
  );
  for (const wrong of ['=', 'A', 'AB==', 'AB+/', 'AB', 'A A A', 'ÄÖ'])
    expect(fromBase64Url(wrong)).toBeUndefined();
});
