import { existsSync, writeFileSync } from 'node:fs';
import { relative, isAbsolute, resolve } from 'node:path';
import { readRelease, releaseFile, releaseList } from '@besalock/core';
import {
  asKey,
  newReleaseSeed,
  openExport,
  sealExport,
  sign,
  signingPublicKey,
  toBase64Url,
  utf8ToBytes,
  type ReleaseSeed,
} from '@besalock/crypto';

/** The key file is protected by its passphrase, in the format of an export file. */
export function makeKey(path: string, passphrase: string): string {
  const inside = relative(resolve(import.meta.dirname, '..'), resolve(path));
  if (!inside.startsWith('..') && !isAbsolute(inside))
    throw new Error('Keep the key outside the source code, for example on a USB stick.');
  if (existsSync(path)) throw new Error('This file exists already. It was not changed.');
  if (passphrase.length < 16) throw new Error('Take a passphrase of at least 16 characters.');
  const seed = newReleaseSeed();
  writeFileSync(path, sealExport(passphrase, seed), { flag: 'wx', mode: 0o600 });
  return toBase64Url(signingPublicKey(seed));
}

export function openKey(file: Uint8Array, passphrase: string): ReleaseSeed {
  const seed = openExport(passphrase, file);
  if (seed?.length !== 32) throw new Error('Wrong passphrase, or this is no key file.');
  return asKey<ReleaseSeed>(seed);
}

/** Text of the signed release.json. */
export function signRelease(text: string, seed: ReleaseSeed): string {
  const { list } = releaseFile.parse(JSON.parse(text));
  releaseList.parse(JSON.parse(list));
  const signature = toBase64Url(sign('release', seed, utf8ToBytes(list)));
  const signed = `${JSON.stringify({ list, signature })}\n`;
  if (readRelease(signed, toBase64Url(signingPublicKey(seed))) === undefined)
    throw new Error('The signature could not be checked.');
  return signed;
}
