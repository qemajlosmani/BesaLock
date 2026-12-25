/** Starts the server in the container of deploy/nas/compose.yaml. */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { VERSION } from '@besalock/core';

const env = process.env;
const program = join(import.meta.dirname, 'server.mjs');
const [data, waiting, version] = ['/data/besalock.db', '/data/restore.db', '/data/version.txt'];

env['BESALOCK_ORIGIN'] = new URL(
  `https://${(env['BESALOCK_ADDRESS'] ?? '').trim()}:${env['BESALOCK_PUBLIC_PORT'] ?? ''}`,
).origin;

if (existsSync(waiting)) {
  const { status } = spawnSync(process.execPath, [program, 'restore', waiting], {
    stdio: 'inherit',
  });
  if (status !== 0) console.error('\nTHE RESTORE FAILED. BesaLock starts with the present data.\n');
  // Only the copy that "prepare" made. The file itself is still in the folder "restore".
  rmSync(waiting, { force: true });
}

// A new version can change the database at its first start, and older ones then refuse it.
const before = existsSync(version) ? readFileSync(version, 'utf8') : '';
if (existsSync(data) && before !== VERSION) {
  const name = `before-${VERSION}-${new Date().toISOString().replace(/[:.]/g, '-')}.db`;
  const db = new DatabaseSync(data);
  await backup(db, `/backups/${name}.unfinished`);
  db.close();
  renameSync(`/backups/${name}.unfinished`, `/backups/${name}`);
  console.log(`Backup from before the update: ${name}`);
}
if (before !== VERSION) writeFileSync(version, VERSION);

// The server finds its web app beside the file it was started with.
process.argv.splice(1, Infinity, program);
await import(program);
