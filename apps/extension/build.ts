import { execFileSync } from 'node:child_process';
import { copyFile, cp, rename, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

process.chdir(import.meta.dirname);
const out = resolve(process.argv[2] ?? 'dist');
await rm(out, { recursive: true, force: true });
await build({
  entryPoints: {
    background: 'src/background.ts',
    content: 'src/content.ts',
    'frame/frame': 'src/frame.ts',
  },
  bundle: true,
  format: 'iife',
  target: 'chrome126',
  outdir: out,
  drop: ['debugger'],
  logLevel: 'warning',
});
// Started through Node, because Windows cannot start the pnpm or ng scripts directly.
const ng = fileURLToPath(import.meta.resolve('@angular/cli/bin/ng.js'));
const built = join(out, 'popup-build');
execFileSync(process.execPath, [ng, 'build', '--output-path', built], {
  cwd: 'popup',
  stdio: 'inherit',
});
await rename(join(built, 'browser'), join(out, 'popup'));
await rename(join(built, '3rdpartylicenses.txt'), join(out, 'popup/3rdpartylicenses.txt'));
await rm(built, { recursive: true });
for (const file of ['frame/index.html', 'frame/frame.css', 'frame/logo.svg', 'manifest.json'])
  await copyFile(file, join(out, file));
await cp('icons', join(out, 'icons'), { recursive: true });
