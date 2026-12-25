import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { checkDatabase, Database, isInUse } from './db/database.ts';

const PATTERN = /^besalock-(\d{4}-\d\d-\d\dT[\d-]+Z)\.db$/;
const DAY = 24 * 60 * 60_000;
const stamp = (now: number) => new Date(now).toISOString().replace(/[:.]/g, '-');

/** A reason to show to the operator as it is. */
export class BackupProblem extends Error {}

/** Copies the running database. The file appears under its name only after it was checked. */
export async function backupTo(db: Database, path: string): Promise<void> {
  if (existsSync(path)) throw new BackupProblem(`The file exists already: ${path}`);
  const unfinished = `${path}.unfinished`;
  rmSync(unfinished, { force: true });
  try {
    await db.backup(unfinished);
    checkDatabase(unfinished);
    renameSync(unfinished, path);
  } finally {
    for (const end of ['', '-wal', '-shm']) rmSync(unfinished + end, { force: true });
  }
}

export const listBackups = (folder: string): string[] =>
  existsSync(folder)
    ? readdirSync(folder)
        .filter((file) => PATTERN.test(file))
        .sort()
    : [];

/** One dated file per call, the oldest ones beyond `keep` are deleted. */
export async function rotateBackups(
  db: Database,
  folder: string,
  now: number,
  keep = 14,
): Promise<string> {
  mkdirSync(folder, { recursive: true });
  const name = `besalock-${stamp(now)}.db`;
  await backupTo(db, join(folder, name));
  // Only after the new one was checked.
  for (const file of listBackups(folder).slice(0, -keep)) rmSync(join(folder, file));
  return name;
}

/** Counts from the newest file, so that many restarts do not push out the older days. */
export function backupIsDue(folder: string, now: number): boolean {
  const newest = listBackups(folder).at(-1);
  if (newest === undefined) return true;
  const age = now - statSync(join(folder, newest)).mtimeMs;
  // A little less than a day, and also after the clock was turned back.
  return age > DAY - 60_000 || age < -DAY;
}

/** What to tell the operator when a backup did not work. */
export function whyFailed(error: unknown, folder: string): string {
  if (error instanceof BackupProblem) return error.message;
  const code = error instanceof Error && 'code' in error ? String(error.code) : '';
  if (code === 'ENOSPC' || code === 'SQLITE_FULL') return `There is no space left in ${folder}.`;
  if (['EACCES', 'EPERM', 'EROFS', 'SQLITE_READONLY', 'SQLITE_CANTOPEN'].includes(code))
    return `BesaLock may not write to ${folder}.`;
  return `Check the folder ${folder} and the free space${code === '' ? '' : ` (${code})`}.`;
}

/**
 * Puts a backup in the place of the database. The present database is moved aside and never
 * deleted. Returns where it is now, or null if there was none.
 */
export function restore(database: string, backup: string, now: number): string | null {
  if (!existsSync(backup)) throw new BackupProblem(`This file does not exist: ${backup}`);
  const fresh = `${database}.restoring`;
  mkdirSync(dirname(database), { recursive: true });
  // Checked as a copy: opening it must not change the backup itself.
  copyFileSync(backup, fresh);
  try {
    try {
      checkDatabase(fresh);
    } catch {
      throw new BackupProblem(
        'This file is damaged or is no BesaLock backup. Nothing was changed.',
      );
    }
    let aside: string | null = null;
    if (existsSync(database)) {
      if (isInUse(database))
        throw new BackupProblem('BesaLock is still running. Stop it first. Nothing was changed.');
      aside = join(dirname(database), `before-restore-${stamp(now)}.db`);
      renameSync(database, aside);
      // Anything left here belongs to the old database and would damage the new one.
      for (const end of ['-wal', '-shm'])
        if (existsSync(database + end)) renameSync(database + end, aside + end);
    }
    renameSync(fresh, database);
    return aside;
  } finally {
    for (const end of ['', '-wal', '-shm']) rmSync(fresh + end, { force: true });
  }
}
