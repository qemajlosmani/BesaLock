/**
 * node release/sign.ts --new-key <key file>          once: make the key
 * node release/sign.ts <release folder> <key file>   sign a finished release
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { releaseFile, releaseList } from '@besalock/core';
import { bytesToHex, hash, signingPublicKey, toBase64Url } from '@besalock/crypto';
import { askFrom } from '../apps/cli/src/ask.ts';
import { makeKey, openKey, signRelease } from './keys.ts';

const PUBLIC = resolve(import.meta.dirname, 'public-key.txt');
const ask = askFrom(process.stdin, process.stderr);

async function main([first, second]: string[]): Promise<void> {
  if (first === undefined || second === undefined)
    throw new Error('Use: sign.ts --new-key <key file>, or: sign.ts <release folder> <key file>');
  if (first === '--new-key') {
    if (existsSync(PUBLIC)) throw new Error(`There is a key already, see ${PUBLIC}`);
    const passphrase = await ask.secret('New passphrase for the key file');
    if ((await ask.secret('Repeat it')) !== passphrase)
      throw new Error('The two passphrases are different.');
    writeFileSync(PUBLIC, `${makeKey(second, passphrase)}\n`, { flag: 'wx' });
    console.log(`Key file: ${second}`);
    console.log(`Public key: ${PUBLIC}. It belongs into Git, the key file never does.`);
    console.log('Build the release again, so that it knows the key, and then sign it.');
    return;
  }
  const file = join(first, 'web/release.json');
  const text = readFileSync(file, 'utf8');
  // Sign only what lies here, not what a list claims.
  const list = releaseList.parse(JSON.parse(releaseFile.parse(JSON.parse(text)).list));
  for (const { path, sha256 } of list.files)
    if (bytesToHex(hash(readFileSync(join(first, path)))) !== sha256)
      throw new Error(`${path} was changed after the build. Build the release again.`);
  const seed = openKey(readFileSync(second), await ask.secret('Passphrase of the key file'));
  const known = existsSync(PUBLIC) ? readFileSync(PUBLIC, 'utf8').trim() : '';
  if (toBase64Url(signingPublicKey(seed)) !== known)
    throw new Error('This key does not belong to release/public-key.txt.');
  writeFileSync(file, signRelease(text, seed));
  seed.fill(0);
  console.log(`Signed: BesaLock ${list.version}, ${list.files.length} files.`);
}
try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Not signed.');
  process.exitCode = 1;
}
