/**
 * Makes the folder for a NAS from a finished release: node release/nas.ts [<release folder>]
 * It needs no build on the NAS, only two public images, and fits x86-64 and ARM64.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { VERSION } from '@besalock/core';
import { build } from 'esbuild';
import { replaceFolder } from './in-use.ts';
import { zip } from './zip.ts';

const root = resolve(import.meta.dirname, '..');
const from = resolve(process.argv[2] ?? join(root, 'dist', `besalock-${VERSION}`));
if (!existsSync(join(from, 'web/release.json')))
  throw new Error(`There is no finished release in ${from}. Run node release/build.ts first.`);
const out = join(root, 'dist', `besalock-nas-${VERSION}`);
const unfinished = `${out}.unfinished`;
const program = join(unfinished, 'besalock/program');
mkdirSync(program, { recursive: true });

for (const part of ['server.mjs', 'web', 'node_modules', 'licences.txt'])
  cpSync(join(from, part), join(program, part), {
    recursive: true,
    // Of the database library only what runs in the container.
    filter: (path) => !path.endsWith('.node') || /[\\/]linux-(x64|arm64)\.node$/.test(path),
  });
await build({
  entryPoints: { prepare: 'release/nas-prepare.ts', start: 'release/nas-start.ts' },
  absWorkingDir: root,
  outdir: program,
  outExtension: { '.js': '.mjs' },
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node26',
  logLevel: 'warning',
});
for (const [file, place] of [
  ['compose.yaml', 'compose.yaml'],
  ['README.md', 'README.md'],
  ['Caddyfile', 'program/Caddyfile'],
] as const)
  cpSync(join(root, 'deploy/nas', file), join(unfinished, 'besalock', place));

const files = readdirSync(unfinished, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => join(entry.parentPath, entry.name))
  .map((full) => ({
    path: relative(unfinished, full).replaceAll('\\', '/'),
    content: readFileSync(full),
  }))
  .sort((a, b) => (a.path < b.path ? -1 : 1));
writeFileSync(join(unfinished, `besalock-nas-${VERSION}.zip`), zip(files));
replaceFolder(unfinished, out);
console.log(`Done: ${out}`);
