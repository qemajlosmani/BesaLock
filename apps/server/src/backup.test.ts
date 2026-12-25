import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { backupIsDue, backupTo, listBackups, restore, rotateBackups, whyFailed } from './backup.ts';
import { Database } from './db/database.ts';
import { readSettings } from './settings.ts';

const NOW = 1_798_200_000_000;
const DAY = 86_400_000;
let folder: string;
let live: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'besalock-backup-'));
  live = join(folder, 'besalock.db');
});
afterEach(() => {
  rmSync(folder, { recursive: true, force: true });
});
const filled = (value: string) => {
  const db = new Database(live);
  db.setSetting('test', value);
  return db;
};
const read = (path: string) => {
  const db = new Database(path);
  const value = db.setting('test');
  db.close();
  return value;
};

test('restore brings the backup back and keeps the data from before', async () => {
  const db = filled('old');
  const backup = join(folder, 'one.db');
  await backupTo(db, backup);
  db.setSetting('test', 'new');
  // Not while anyone has it open, also when that one does nothing right now.
  expect(() => restore(live, backup, NOW)).toThrow('still running');
  expect(db.setting('test')).toBe('new');
  db.close();
  const aside = restore(live, backup, NOW);
  expect(read(live)).toBe('old');
  expect(read(aside ?? '')).toBe('new');
  // The backup itself is still there and unchanged.
  expect(read(backup)).toBe('old');
  expect(readdirSync(folder).filter((name) => /restoring|unfinished/.test(name))).toEqual([]);
});

test('restore works on an empty computer', async () => {
  const db = filled('old');
  const backup = join(folder, 'one.db');
  await backupTo(db, backup);
  db.close();
  const other = join(folder, 'new', 'besalock.db');
  expect(restore(other, backup, NOW)).toBeNull();
  expect(read(other)).toBe('old');
});

test('a damaged or foreign file changes nothing', async () => {
  const db = filled('mine');
  const backup = join(folder, 'one.db');
  await backupTo(db, backup);
  db.close();
  const bytes = readFileSync(backup);
  const cases = {
    empty: Buffer.alloc(0),
    text: Buffer.from('no database'),
    half: bytes.subarray(0, bytes.length / 2),
    broken: Buffer.concat([
      bytes.subarray(0, 4096),
      Buffer.alloc(8192, 0xff),
      bytes.subarray(12_288),
    ]),
  };
  for (const [name, content] of Object.entries(cases)) {
    const file = join(folder, `${name}.bin`);
    writeFileSync(file, content);
    expect(() => restore(live, file, NOW), name).toThrow('Nothing was changed');
  }
  expect(() => restore(live, join(folder, 'nowhere.db'), NOW)).toThrow('does not exist');
  expect(read(live)).toBe('mine');
});

test('one backup a day, however often BesaLock starts, and 14 are kept', async () => {
  const db = filled('x');
  const backups = join(folder, 'backups');
  expect(backupIsDue(backups, NOW)).toBe(true);
  for (let day = 0; day < 16; day++) {
    const at = NOW + day * DAY;
    const name = await rotateBackups(db, backups, at);
    utimesSync(join(backups, name), at / 1000, at / 1000);
    expect(backupIsDue(backups, at + DAY / 2)).toBe(false);
    expect(backupIsDue(backups, at + DAY)).toBe(true);
  }
  const names = listBackups(backups);
  expect(names).toHaveLength(14);
  expect(names[0]).toContain(new Date(NOW + 2 * DAY).toISOString().slice(0, 10));
  // A backup never replaces a file, and other files are never deleted.
  await expect(backupTo(db, join(backups, names[0] ?? ''))).rejects.toThrow('exists already');
  writeFileSync(join(backups, 'mine.txt'), 'x');
  await rotateBackups(db, backups, NOW + 20 * DAY, 1);
  expect(existsSync(join(backups, 'mine.txt'))).toBe(true);
  db.close();
});

test('a failed backup leaves no half file and says why', async () => {
  const db = filled('x');
  writeFileSync(join(folder, 'blocked'), 'a file, not a folder');
  await expect(rotateBackups(db, join(folder, 'blocked'), NOW)).rejects.toThrow();
  await expect(backupTo(db, join(folder, 'missing', 'x.db'))).rejects.toThrow();
  db.close();
  const failed = (code: string) => whyFailed(Object.assign(new Error('x'), { code }), 'D:/b');
  expect(failed('ENOSPC')).toBe('There is no space left in D:/b.');
  expect(failed('SQLITE_FULL')).toBe('There is no space left in D:/b.');
  expect(failed('EPERM')).toBe('BesaLock may not write to D:/b.');
  expect(failed('OTHER')).toContain('(OTHER)');
});

test('the data lies outside the program unless the operator says otherwise', () => {
  const program = join(folder, 'server.mjs');
  const plain = readSettings({}, program);
  expect(plain.database).not.toContain(folder);
  expect(plain).toMatchObject({ hostname: '127.0.0.1', port: 8787, web: null, trustProxy: false });
  const set = readSettings({ BESALOCK_DATA: folder, BESALOCK_PORT: '8686' }, program);
  expect(set).toMatchObject({ database: live, backups: join(folder, 'backups') });
  expect(readSettings({ BESALOCK_BACKUPS: '' }, program).backups).toBeNull();
  expect(() => readSettings({ BESALOCK_PORT: 'x' }, program)).toThrow('BESALOCK_PORT');
  expect(() => readSettings({ BESALOCK_ORIGIN: 'http://far.example' }, program)).toThrow('https');
});
