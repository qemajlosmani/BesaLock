import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { checkWebApp } from '@besalock/client';
import {
  compareVersions,
  readRelease,
  releaseList,
  VERSION,
  type ReleaseList,
} from '@besalock/core';
import {
  bytesToHex,
  hash,
  newReleaseSeed,
  sign,
  signingPublicKey,
  toBase64Url,
  utf8ToBytes,
} from '@besalock/crypto';
import { makeKey, openKey, signRelease } from '@besalock/release/keys';
import { expect, test } from 'vitest';
import { run } from '../apps/cli/src/commands.ts';
import { FileStorage } from '../apps/cli/src/file-storage.ts';

const seed = newReleaseSeed();
const key = toBase64Url(signingPublicKey(seed));
const FILES = {
  'web/index.html': '<h1>app</h1>',
  'web/main-ABCDEFGH.js': 'start()',
  'server.mjs': 's',
};
const listOf = (files: Record<string, string>, version = '1.0.0'): ReleaseList => ({
  format: 1,
  product: 'BesaLock',
  version,
  files: Object.entries(files).map(([path, text]) => ({
    path,
    size: text.length,
    sha256: bytesToHex(hash(utf8ToBytes(text))),
  })),
});
const unsigned = (list: unknown) => JSON.stringify({ list: JSON.stringify(list), signature: null });
const signed = (list = listOf(FILES)) => signRelease(unsigned(list), seed);

/** Delivers the web app, and whatever a test puts over it. */
const serverWith = (over: Record<string, string | number> = {}): typeof fetch => {
  const files: Record<string, string | number> = {
    '/': FILES['web/index.html'],
    '/index.html': FILES['web/index.html'],
    '/main-ABCDEFGH.js': FILES['web/main-ABCDEFGH.js'],
    '/release.json': signed(),
    ...over,
  };
  return (input) => {
    const answer = files[new URL(String(input)).pathname] ?? 404;
    return Promise.resolve(
      typeof answer === 'number' ? new Response('', { status: answer }) : new Response(answer),
    );
  };
};
const check = (over?: Record<string, string | number>, by = key) =>
  checkWebApp(serverWith(over), 'https://vault.example', by);

test('the signed web app is accepted', async () => {
  expect(await check()).toEqual({ result: 'fine', version: '1.0.0' });
});

test('A28: a changed web app release is refused', async () => {
  expect(await check({ '/main-ABCDEFGH.js': 'steal()' })).toMatchObject({
    result: 'changed',
    changed: ['/main-ABCDEFGH.js'],
  });
  expect(await check({ '/main-ABCDEFGH.js': 'start();steal()' })).toMatchObject({
    result: 'changed',
  });
  expect(await check({ '/main-ABCDEFGH.js': 404 })).toMatchObject({ result: 'changed' });
  // Honest under its name, changed at the address people open.
  expect(await check({ '/': '<h1>false</h1>' })).toMatchObject({
    result: 'changed',
    changed: ['/'],
  });
  // A list that fits the changed file, but signed by nobody or by somebody else.
  const list = listOf({ ...FILES, 'web/main-ABCDEFGH.js': 'steal()' });
  const forged = { '/main-ABCDEFGH.js': 'steal()' };
  const other = newReleaseSeed();
  for (const text of [
    unsigned(list),
    signRelease(unsigned(list), other),
    JSON.stringify({
      list: JSON.stringify(list),
      signature: (JSON.parse(signed()) as { signature: string }).signature,
    }),
    '{}',
    '<h1>app</h1>',
  ])
    expect(await check({ ...forged, '/release.json': text })).toEqual({ result: 'unsigned' });
  expect(await check({ '/release.json': 404 })).toEqual({ result: 'unsigned' });
  expect(await check({ '/release.json': 500 })).toEqual({ result: 'unreachable' });
  expect(await check({}, '')).toEqual({ result: 'unsigned' });
});

test('a signature for something else is no release signature', () => {
  const list = JSON.stringify(listOf(FILES));
  const entry = sign('entry', seed as never, utf8ToBytes(list));
  expect(readRelease(JSON.stringify({ list, signature: toBase64Url(entry) }), key)).toBeUndefined();
});

test('lists with strange paths or values are refused even when signed', () => {
  const good = listOf(FILES);
  const [file] = good.files;
  for (const path of ['../x', '/x', 'web/../x', 'web//x', 'c:x', 'web\\x', 'web/.x', '', 'web/'])
    expect(releaseList.safeParse({ ...good, files: [{ ...file, path }] }).success, path).toBe(
      false,
    );
  for (const change of [
    { format: 2 },
    { version: '1.0' },
    { product: 'Other' },
    { files: [] },
    { files: [file, file] },
    { more: 1 },
  ])
    expect(releaseList.safeParse({ ...good, ...change }).success, JSON.stringify(change)).toBe(
      false,
    );
});

test('versions are compared by number', () => {
  expect(compareVersions('1.10.0', '1.9.9')).toBeGreaterThan(0);
  expect(compareVersions('1.0.0', '1.0.0')).toBe(0);
  expect(compareVersions('0.9.9', '1.0.0')).toBeLessThan(0);
});

test('the key file needs its passphrase, stays outside the source code, and is never replaced', () => {
  const folder = mkdtempSync(join(tmpdir(), 'besalock-key-'));
  try {
    const file = join(folder, 'release.key');
    const made = makeKey(file, 'a long test passphrase');
    const bytes = readFileSync(file);
    expect(toBase64Url(signingPublicKey(openKey(bytes, 'a long test passphrase')))).toBe(made);
    expect(() => openKey(bytes, 'wrong')).toThrow('Wrong passphrase');
    expect(() => makeKey(file, 'a long test passphrase')).toThrow('exists already');
    expect(() => makeKey(join(folder, 'b'), 'short')).toThrow('16 characters');
    const inside = resolve(import.meta.dirname, '../release/x.key');
    expect(() => makeKey(inside, 'a long test passphrase')).toThrow('outside the source code');
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('the command line warns about a changed web app', async () => {
  const cli = async (over?: Record<string, string | number>, releaseKey: string = key) => {
    const lines: string[] = [];
    const code = await run(['verify', 'vault.example'], {
      storage: new FileStorage(join(tmpdir(), 'besalock-none.json')),
      releaseKey,
      ask: { secret: () => Promise.resolve('') },
      fetch: serverWith(over),
      now: () => 0,
      deviceName: 'cli',
      print: (text) => lines.push(text),
      say: (text) => lines.push(text),
      terminal: false,
    });
    return `${code} ${lines.join('\n')}`;
  };
  expect(await cli()).toBe('0 The web app is the signed version 1.0.0.');
  expect(await cli({ '/main-ABCDEFGH.js': 'x' })).toMatch(/^1 SECURITY WARNING.*main-ABCDEFGH/);
  expect(await cli({ '/release.json': '{}' })).toMatch(/^1 SECURITY WARNING.*signature/);
  expect(await cli({}, '')).toMatch(/^1 .*without a release key/);
});

test('one version number everywhere', () => {
  for (const file of ['package.json', 'apps/extension/manifest.json']) {
    const text = readFileSync(resolve(import.meta.dirname, '..', file), 'utf8');
    expect((JSON.parse(text) as { version: string }).version, file).toBe(VERSION);
  }
});
