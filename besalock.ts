/**
 * BesaLock for real use on this computer. Needs only Node.js:
 *
 *   node besalock.ts                    start
 *   node besalock.ts update             build the program anew from this folder; while BesaLock is
 *                                       running, the new one is used from the next start on
 *   node besalock.ts backup [file]      one more backup
 *   node besalock.ts backups            list the backups
 *   node besalock.ts restore <file>     go back to a backup
 *
 * It runs the finished release in dist/, not the source code, and its data lies outside this
 * folder. Nothing here deletes data.
 */
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { VERSION } from './packages/core/src/meta.ts';
import { replaceFolder, usedBy } from './release/in-use.ts';

const PORT = Number(process.env['BESALOCK_PORT'] ?? 8686);
const dist = join(import.meta.dirname, 'dist');
const release = join(dist, `besalock-${VERSION}`);
/** A new build that waits here until nothing runs from the release folder any more. */
const next = `${release}.next`;
const server = join(release, 'server.mjs');
// Always the same folder: the browser takes an extension from another folder for a new one, and the
// device would have to be added again after every update.
const extension = join(dist, 'extension');
const env = {
  ...process.env,
  BESALOCK_PORT: String(PORT),
  BESALOCK_DATA: process.env['BESALOCK_DATA'] ?? join(homedir(), 'BesaLock'),
};
const [command, ...rest] = process.argv.slice(2);

const stop = (message: string): never => {
  console.error(`\n${message}\n`);
  process.exit(1);
};
function build(): void {
  if (!existsSync(join(import.meta.dirname, 'node_modules')))
    stop('The folder node_modules is missing. See "Work on the code" in README.md.');
  const waits = usedBy(release) !== null;
  const { status } = spawnSync(
    process.execPath,
    ['release/build.ts', '--out', waits ? next : release],
    {
      cwd: import.meta.dirname,
      stdio: 'inherit',
    },
  );
  if (status !== 0) stop('BesaLock could not be built. The reason is above.');
  // Also when an older version runs: its extension stays until the start of the new one.
  const running = readdirSync(dist).some(
    (name) => /^besalock-[\d.]+$/.test(name) && usedBy(join(dist, name)) !== null,
  );
  if (running)
    console.log(
      '\nBesaLock is running. Stop it with Ctrl+C and start it again to use the new version.\n',
    );
  // Older than what was just built.
  if (!waits) rmSync(next, { recursive: true, force: true });
  if (!running) placeExtension(true);
}
function takeNext(): void {
  if (!existsSync(join(next, 'server.mjs'))) return;
  const user = usedBy(release);
  if (user !== null)
    stop(`A new version is ready, but ${release} is in use by ${user}. Stop that BesaLock first.`);
  replaceFolder(next, release);
  placeExtension(true);
  console.log('The new version is in place. Reload the extension in the browser.');
}
function placeExtension(always: boolean): void {
  const manifest = join(extension, 'manifest.json');
  const present =
    existsSync(manifest) &&
    (JSON.parse(readFileSync(manifest, 'utf8')) as { version?: string }).version === VERSION;
  if (present && !always) return;
  rmSync(extension, { recursive: true, force: true });
  cpSync(join(release, 'extension'), extension, { recursive: true });
}
const portIsFree = () =>
  new Promise<boolean>((done) => {
    const probe = createServer();
    probe.once('error', () => {
      done(false);
    });
    probe.listen(PORT, '127.0.0.1', () => {
      probe.close(() => {
        done(true);
      });
    });
  });

if (command === 'update') build();
else if (command === undefined) {
  if (!(await portIsFree()))
    stop(
      `Port ${PORT} is taken. BesaLock may be running already: look at http://localhost:${PORT}, or for another window that runs it.`,
    );
  takeNext();
}
if (command !== 'update') {
  if (!existsSync(server)) build();
  if (command === undefined) {
    placeExtension(false);
    console.log(`\n  Extension: ${extension}\n  Stop:      Ctrl+C\n`);
  }
  const files = rest.map((file) => resolve(file));
  const running = spawn(process.execPath, [server, ...(command ? [command, ...files] : [])], {
    stdio: 'inherit',
    env,
  });
  // Ctrl+C reaches the server as well. Wait until it is gone.
  process.on('SIGINT', () => undefined);
  running.on('exit', (code) => process.exit(code ?? 0));
}
