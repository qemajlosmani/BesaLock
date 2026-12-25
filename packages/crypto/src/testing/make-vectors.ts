// Prints the fixed test vectors. Run it only for a new format: `node src/testing/make-vectors.ts`.
// A change in vectors.json for format 1 means that existing data can no longer be read.
import { sealExportWith } from '../export-file.ts';
import { BOX_TYPES, sealBox } from '../box.ts';
import { bytesToHex, concatBytes, u32, u64, u8, utf8ToBytes } from '../bytes.ts';
import {
  asKey,
  type AccountKey,
  type ReleaseSeed,
  type RootSeed,
  type SharingSeed,
  type SigningSeed,
} from '../keys.ts';
import { passwordMark } from '../leaks.ts';
import { publicKeysOf, VAULT_WRAP, vaultKeyContext, wrapFor } from '../sharing.ts';
import { invitationMac, invitationSecret, recordHash, sign } from '../signatures.ts';
import {
  passkeyPrfInput,
  unlockWithPasskey,
  unlockWithPassphrase,
  unlockWithRecoveryKey,
} from '../unlock.ts';
import { pad } from '../vault.ts';

const fill = (value: number, length: number) => new Uint8Array(length).fill(value);
const hex = bytesToHex;

export function makeVectors() {
  const accountId = fill(0x11, 16);
  const vaultId = fill(0x22, 16);
  const entryId = fill(0x33, 16);
  const key = fill(0x44, 32);
  const nonce = fill(0x55, 24);
  const secretKey = fill(0x66, 16);
  const content = utf8ToBytes('{"schema":1}');
  const contexts = {
    accountKey: concatBytes(accountId, u8(1), fill(0x77, 16)),
    userSecrets: accountId,
    entryKey: concatBytes(vaultId, entryId, u64(7), u32(2)),
    entryContent: concatBytes(vaultId, entryId, u64(7)),
    vaultInfo: concatBytes(vaultId, u32(2)),
    deviceNotes: accountId,
    kitNote: accountId,
  };
  const seal = (type: keyof typeof contexts, plaintext: Uint8Array) => ({
    type: BOX_TYPES[type],
    key: hex(key),
    context: hex(contexts[type]),
    plaintext: hex(plaintext),
    nonce: hex(nonce),
    box: hex(sealBox(BOX_TYPES[type], key, contexts[type], plaintext, nonce)),
  });
  // "ﬁ" (one character) becomes "fi" under NFKC.
  const passphrase = 'correct ﬁsh battery Käse';
  const unlock = unlockWithPassphrase(passphrase, secretKey, accountId);
  const recovery = unlockWithRecoveryKey(key, accountId);
  const publicKeys = publicKeysOf({
    signing: asKey<SigningSeed>(fill(0x88, 32)),
    sharing: asKey<SharingSeed>(fill(0x99, 32)),
  });
  const wrapRef = { vaultId, epoch: 2, recipientId: accountId };
  const seeds = { kem: fill(0xaa, 64), nonce };
  const wrapped = wrapFor(
    BOX_TYPES.vaultKey,
    VAULT_WRAP,
    publicKeys.sharing,
    vaultKeyContext(wrapRef),
    key,
    seeds,
  );
  const record = utf8ToBytes('record');
  const signature = sign('entry', asKey<SigningSeed>(fill(0x88, 32)), record);
  return {
    format: 1,
    boxes: {
      accountKey: seal('accountKey', key),
      userSecrets: seal('userSecrets', fill(0x12, 64)),
      entryKey: seal('entryKey', key),
      entryContent: seal('entryContent', pad(content)),
      vaultInfo: seal('vaultInfo', pad(content)),
      deviceNotes: seal('deviceNotes', pad(content)),
      kitNote: seal('kitNote', pad(content)),
    },
    passwordMark: {
      accountKey: hex(key),
      password: passphrase,
      mark: passwordMark(asKey<AccountKey>(key), passphrase),
    },
    passphrase: {
      passphrase,
      secretKey: hex(secretKey),
      accountId: hex(accountId),
      unlock: hex(unlock.unlock),
      auth: hex(unlock.auth),
    },
    recovery: {
      recoveryKey: hex(key),
      accountId: hex(accountId),
      unlock: hex(recovery.unlock),
      auth: hex(recovery.auth),
    },
    passkey: {
      prfInput: hex(passkeyPrfInput(accountId)),
      prfOutput: hex(key),
      accountId: hex(accountId),
      unlock: hex(unlockWithPasskey(key, accountId).unlock),
      auth: hex(unlockWithPasskey(key, accountId).auth),
    },
    wrappedVaultKey: {
      sharingSeed: hex(fill(0x99, 32)),
      vaultId: hex(vaultId),
      epoch: 2,
      recipientId: hex(accountId),
      vaultKey: hex(key),
      wrapped: hex(wrapped),
    },
    signatures: {
      seed: hex(fill(0x88, 32)),
      publicKey: hex(publicKeys.signing),
      record: hex(record),
      entry: hex(signature),
      entryHash: hex(recordHash('entry', record, signature)),
      release: hex(sign('release', asKey<ReleaseSeed>(fill(0x88, 32)), record)),
      companyLog: hex(sign('companyLog', asKey<RootSeed>(fill(0x88, 32)), record)),
    },
    exportFile: {
      passphrase,
      content: hex(content),
      salt: hex(secretKey),
      nonce: hex(nonce),
      file: hex(sealExportWith(passphrase, content, { salt: secretKey, nonce })),
    },
    invitation: {
      secret: hex(secretKey),
      invitationId: hex(entryId),
      userId: hex(accountId),
      signingKey: hex(publicKeys.signing),
      sharingKeyByte: 'bb',
      derivedSecret: hex(invitationSecret(asKey<RootSeed>(key), entryId, 'anna@example.com')),
      mac: hex(
        invitationMac(secretKey, entryId, {
          userId: accountId,
          signingKey: publicKeys.signing,
          sharingKey: fill(0xbb, 1216),
        }),
      ),
    },
  };
}

if (import.meta.main) process.stdout.write(`${JSON.stringify(makeVectors(), null, 2)}\n`);
