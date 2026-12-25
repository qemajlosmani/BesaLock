/**
 * Builds everything people get into one folder: node release/build.ts [--out <folder>]
 * The list of files in it is not signed yet, see release/sign.ts.
 */
import { execFile } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { parseArgs, promisify } from 'node:util';
import { PRODUCT_NAME, VERSION, type ReleaseList } from '@besalock/core';
import { bytesToHex, fromBase64Url, hash } from '@besalock/crypto';
import { build, type BuildOptions } from 'esbuild';
import { replaceFolder, usedBy } from './in-use.ts';
import { licenceText, noticesFor } from './licences.ts';
import { zip } from './zip.ts';

const run = promisify(execFile);
const root = resolve(import.meta.dirname, '..');
const at = (...parts: string[]) => join(root, ...parts);

const { values } = parseArgs({ options: { out: { type: 'string' }, key: { type: 'string' } } });
const out = resolve(values.out ?? at('dist', `besalock-${VERSION}`));
const unfinished = `${out}.unfinished`;
const keyFile = values.key ?? at('release/public-key.txt');
const key = existsSync(keyFile) ? readFileSync(keyFile, 'utf8').trim() : '';
if (key !== '' && fromBase64Url(key)?.length !== 32)
  throw new Error(`Not a public key: ${keyFile}`);

// Before any work, and once more when everything is ready.
const user = usedBy(out);
if (user !== null) {
  console.error(`${out} is in use by ${user}. Stop BesaLock, or choose another folder with --out.`);
  process.exit(1);
}
rmSync(unfinished, { recursive: true, force: true });
mkdirSync(unfinished, { recursive: true });

const define = { BESALOCK_RELEASE_KEY: JSON.stringify(key) };
const bundled = new Set<string>();
/** Without source maps, and without anything the browser's or Node's debugger would stop at. */
async function bundle(options: BuildOptions): Promise<void> {
  const { metafile } = await build({
    bundle: true,
    metafile: true,
    define,
    drop: ['debugger'],
    logLevel: 'warning',
    absWorkingDir: root,
    ...options,
  });
  for (const file of Object.keys(metafile?.inputs ?? {})) bundled.add(at(file));
}
const forNode = { platform: 'node', format: 'esm', target: 'node24' } as const;
const ng = at('apps/web/node_modules/@angular/cli/bin/ng.js');

console.log(`Building ${PRODUCT_NAME} ${VERSION}. This takes about a minute…`);
const webOut = join(unfinished, 'web-build');
await Promise.all([
  bundle({
    ...forNode,
    entryPoints: ['apps/server/src/main.ts'],
    outfile: join(unfinished, 'server.mjs'),
    external: ['better-sqlite3'],
  }),
  bundle({
    ...forNode,
    entryPoints: ['apps/cli/src/main.ts'],
    outfile: join(unfinished, 'cli/besalock.mjs'),
  }),
  run(
    process.execPath,
    [
      ng,
      'build',
      '--output-path',
      webOut,
      '--define',
      `BESALOCK_RELEASE_KEY=${define.BESALOCK_RELEASE_KEY}`,
    ],
    { cwd: at('apps/web') },
  ),
  run(process.execPath, ['build.ts', join(unfinished, 'extension')], { cwd: at('apps/extension') }),
]);
const web = join(unfinished, 'web');
renameSync(join(webOut, 'browser'), web);
await bundle({
  entryPoints: ['apps/web/sw/sw.ts'],
  tsconfig: at('apps/web/sw/tsconfig.json'),
  outfile: join(web, 'sw.js'),
  format: 'iife',
  target: 'chrome126',
  minify: true,
});

// The database library cannot be bundled. Its own sources are not needed to run it.
const sqlite = at('apps/server/node_modules/better-sqlite3');
for (const part of ['lib', 'prebuilds', 'package.json', 'LICENSE'])
  cpSync(join(sqlite, part), join(unfinished, 'node_modules/better-sqlite3', part), {
    recursive: true,
    dereference: true,
  });

// Angular lists what it put into the web app and the popup itself.
const notices = noticesFor([...bundled, join(sqlite, 'package.json')]);
for (const file of [
  join(webOut, '3rdpartylicenses.txt'),
  join(unfinished, 'extension/popup/3rdpartylicenses.txt'),
]) {
  for (const part of readFileSync(file, 'utf8').split(/^-{80}\r?\n/m)) {
    const [, name, text] = /^Package: (\S+)\r?\n([\s\S]+)$/.exec(part) ?? [];
    if (name === undefined || text === undefined || name.startsWith('@besalock/')) continue;
    if (![...notices.keys()].some((known) => known.startsWith(`${name} `)))
      notices.set(name, text.trim());
  }
  rmSync(file);
}
for (const [name, file] of [
  ['Inter', 'inter.txt'],
  ['Tabler Icons', 'tabler-icons.txt'],
] as const)
  notices.set(name, readFileSync(at('packages/ui/licences', file), 'utf8').trim());
// These two are inside packages above and ask for a mention of their own.
notices.set(
  'Public Suffix List (inside tldts)',
  'Mozilla Public License 2.0, https://mozilla.org/MPL/2.0/\nSource: https://publicsuffix.org/list/',
);
notices.set('SQLite (inside better-sqlite3)', 'Public domain, https://sqlite.org/copyright.html');
notices.set(
  'Tailwind CSS (parts of the style sheets)',
  readFileSync(join(at('apps/web/node_modules/tailwindcss'), 'LICENSE'), 'utf8').trim(),
);
const licences = licenceText(notices);
for (const folder of ['', 'web', 'extension'])
  writeFileSync(join(unfinished, folder, 'licences.txt'), licences);
rmSync(webOut, { recursive: true });

for (const file of ['Dockerfile', 'compose.yaml', 'Caddyfile'])
  cpSync(at('deploy', file), join(unfinished, 'deploy', file));
cpSync(at('README.md'), join(unfinished, 'README.md'));
cpSync(at('docs/logo.svg'), join(unfinished, 'docs/logo.svg'));

const filesIn = (folder: string) =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .map((full) => ({
      path: relative(folder, full).replaceAll('\\', '/'),
      content: readFileSync(full),
    }))
    .sort((a, b) => (a.path < b.path ? -1 : 1));

for (const { path, content } of filesIn(unfinished)) {
  if (path.endsWith('.map') || /^\/[/*][#@] sourceMappingURL=/m.test(content.toString('latin1')))
    throw new Error(`Source map in ${path}`);
  if (content.includes('SAMPLE-RECOVERY-KEY')) throw new Error(`Sample data in ${path}`);
}

writeFileSync(
  join(unfinished, `besalock-extension-${VERSION}.zip`),
  zip(filesIn(join(unfinished, 'extension'))),
);
const list: ReleaseList = {
  format: 1,
  product: PRODUCT_NAME,
  version: VERSION,
  files: filesIn(unfinished).map(({ path, content }) => ({
    path,
    size: content.length,
    sha256: bytesToHex(hash(content)),
  })),
};
writeFileSync(
  join(web, 'release.json'),
  `${JSON.stringify({ list: JSON.stringify(list), signature: null })}\n`,
);

// Only now, so that a failed build leaves the last good one alone.
replaceFolder(unfinished, out);
console.log(`Done: ${out}`);
if (key === '') console.log('This release is not signed. See "Sign a release" in README.md.');
else console.log(`Now sign it: node release/sign.ts "${out}" <key file>`);
