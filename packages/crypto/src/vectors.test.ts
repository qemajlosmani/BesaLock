import {
  argon2Sync,
  createCipheriv,
  createHash,
  createHmac,
  createPrivateKey,
  hkdfSync,
  sign as nodeSign,
} from 'node:crypto';
import { ml_kem768_x25519 as xwing } from '@noble/post-quantum/hybrid.js';
import { expect, test } from 'vitest';
import { bytesToHex, concatBytes, hexToBytes, utf8ToBytes } from './bytes.ts';
import { openExport } from './export-file.ts';
import { makeVectors } from './testing/make-vectors.ts';
import { asKey } from './keys.ts';
import { leakHash } from './leaks.ts';
import { unwrapVaultKey } from './sharing.ts';
import vectors from './testing/vectors.json' with { type: 'json' };
import published from './testing/xwing-vectors.json' with { type: 'json' };

test('format 1 still produces the same bytes', () => {
  expect(makeVectors()).toEqual(vectors);
});

test.each(published.vectors)('X-Wing follows the published draft', (vector) => {
  const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
  const { publicKey, secretKey } = xwing.keygen(hexToBytes(vector.seed));
  const sent = xwing.encapsulate(publicKey, hexToBytes(vector.encapsulationSeed));
  expect(hash(publicKey)).toBe(vector.publicKeyHash);
  expect(hash(sent.cipherText)).toBe(vector.ciphertextHash);
  expect(bytesToHex(sent.sharedSecret)).toBe(vector.sharedSecret);
  expect(bytesToHex(xwing.decapsulate(sent.cipherText, secretKey))).toBe(vector.sharedSecret);
});

test('the wrapped vault key of the vectors opens', () => {
  const v = vectors.wrappedVaultKey;
  const ref = {
    vaultId: hexToBytes(v.vaultId),
    epoch: v.epoch,
    recipientId: hexToBytes(v.recipientId),
  };
  const key = unwrapVaultKey(asKey(hexToBytes(v.sharingSeed)), ref, hexToBytes(v.wrapped));
  expect(key && bytesToHex(key)).toBe(v.vaultKey);
});

// From here on everything is computed a second time with Node's own cryptography (OpenSSL),
// written only from docs/data-formats.md.

const nodeKdf = (key: Uint8Array, salt: Uint8Array, info: string) =>
  new Uint8Array(hkdfSync('sha256', key, salt, info, 32));

/** HChaCha20, taken from one ChaCha20 block by subtracting the known start state. */
function hchacha(key: Uint8Array, nonce16: Uint8Array): Uint8Array {
  const stream = createCipheriv('chacha20', key, nonce16).update(new Uint8Array(64));
  const start = concatBytes(utf8ToBytes('expand 32-byte k'), key, nonce16);
  const out = new Uint8Array(32);
  const [block, begin, result] = [stream, start, out].map(
    (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.length),
  ) as [DataView, DataView, DataView];
  [0, 4, 8, 12, 48, 52, 56, 60].forEach((from, i) => {
    result.setUint32(i * 4, block.getUint32(from, true) - begin.getUint32(from, true), true);
  });
  return out;
}

test.each(Object.entries(vectors.boxes))('sealed box %s, second implementation', (_name, v) => {
  const [key, nonce] = [hexToBytes(v.key), hexToBytes(v.nonce)];
  const type = v.type.toString(16).padStart(2, '0');
  const commitment = nodeKdf(key, nonce, `besalock/v1/commit/${type}`);
  const encryptionKey = nodeKdf(key, nonce, `besalock/v1/seal/${type}`);
  const cipher = createCipheriv(
    'chacha20-poly1305',
    hchacha(encryptionKey, nonce.subarray(0, 16)),
    concatBytes(new Uint8Array(4), nonce.subarray(16)),
    { authTagLength: 16 },
  );
  cipher.setAAD(concatBytes(Uint8Array.of(1, v.type), commitment, hexToBytes(v.context)));
  const body = concatBytes(cipher.update(hexToBytes(v.plaintext)), cipher.final());
  const box = concatBytes(Uint8Array.of(1, v.type), nonce, commitment, body, cipher.getAuthTag());
  expect(bytesToHex(box)).toBe(v.box);
});

test('unlock keys, second implementation', () => {
  const v = vectors.passphrase;
  const [secretKey, accountId] = [hexToBytes(v.secretKey), hexToBytes(v.accountId)];
  const stretched = argon2Sync('argon2id', {
    message: v.passphrase.normalize('NFKC'),
    nonce: nodeKdf(secretKey, accountId, 'besalock/v1/argon-salt').subarray(0, 16),
    parallelism: 1,
    memory: 65536,
    passes: 3,
    tagLength: 32,
  });
  const both = concatBytes(new Uint8Array(stretched), secretKey);
  expect(bytesToHex(nodeKdf(both, accountId, 'besalock/v1/unlock'))).toBe(v.unlock);
  expect(bytesToHex(nodeKdf(both, accountId, 'besalock/v1/auth'))).toBe(v.auth);
});

test('passkey, second implementation', () => {
  const v = vectors.passkey;
  const accountId = hexToBytes(v.accountId);
  const input = createHash('sha256').update('besalock/v1/prf').update(accountId).digest('hex');
  expect(input).toBe(v.prfInput);
  const prf = hexToBytes(v.prfOutput);
  expect(bytesToHex(nodeKdf(prf, accountId, 'besalock/v1/unlock-passkey'))).toBe(v.unlock);
  expect(bytesToHex(nodeKdf(prf, accountId, 'besalock/v1/auth-passkey'))).toBe(v.auth);
});

test('password mark and leak hash, second implementation', () => {
  const v = vectors.passwordMark;
  const mark = nodeKdf(
    hexToBytes(v.accountKey),
    utf8ToBytes(v.password),
    'besalock/v1/password-mark',
  );
  expect(Buffer.from(mark.subarray(0, 16)).toString('base64url')).toBe(v.mark);
  for (const password of ['password', 'Käse ﬁsh', ''])
    expect(leakHash(password)).toBe(
      createHash('sha1').update(password).digest('hex').toUpperCase(),
    );
});

test('export file, second implementation', { timeout: 30_000 }, () => {
  const v = vectors.exportFile;
  const [salt, file] = [hexToBytes(v.salt), hexToBytes(v.file)];
  const stretched = argon2Sync('argon2id', {
    message: v.passphrase.normalize('NFKC'),
    nonce: salt,
    parallelism: 1,
    memory: 65536,
    passes: 3,
    tagLength: 32,
  });
  const key = nodeKdf(new Uint8Array(stretched), salt, 'besalock/v1/export');
  const [header, nonce] = [file.slice(0, 25), hexToBytes(v.nonce)];
  const commitment = nodeKdf(key, nonce, 'besalock/v1/commit/08');
  expect(new TextDecoder().decode(header.slice(0, 8))).toBe('BESALOCK');
  expect(header.slice(9)).toEqual(salt);
  expect(file.slice(25, 25 + 58)).toEqual(concatBytes(Uint8Array.of(1, 8), nonce, commitment));
  expect(openExport(v.passphrase, file)).toEqual(hexToBytes(v.content));
  expect(openExport('wrong', file)).toBeUndefined();
  for (const at of [0, 8, 9, 30, 60, file.length - 1]) {
    const changed = file.slice();
    changed[at] = (changed[at] ?? 0) ^ 1;
    expect(openExport(v.passphrase, changed)).toBeUndefined();
  }
});

test('signatures and invitation, second implementation', () => {
  const s = vectors.signatures;
  const pkcs8 = `302e020100300506032b657004220420${s.seed}`;
  const key = createPrivateKey({ key: Buffer.from(pkcs8, 'hex'), format: 'der', type: 'pkcs8' });
  const message = concatBytes(utf8ToBytes('besalock/v1/sig/entry'), hexToBytes(s.record));
  expect(nodeSign(null, message, key).toString('hex')).toBe(s.entry);
  const release = concatBytes(utf8ToBytes('besalock/v1/sig/release'), hexToBytes(s.record));
  expect(nodeSign(null, release, key).toString('hex')).toBe(s.release);
  const v = vectors.invitation;
  const macKey = nodeKdf(hexToBytes(v.secret), hexToBytes(v.invitationId), 'besalock/v1/invite');
  const mac = createHmac('sha256', macKey)
    .update(hexToBytes(v.userId + v.signingKey + v.sharingKeyByte.repeat(1216)))
    .digest('hex');
  expect(mac).toBe(v.mac);
});
