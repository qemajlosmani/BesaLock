import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { run } from '../apps/cli/src/commands.ts';
import { FileStorage } from '../apps/cli/src/file-storage.ts';
import { LeakService } from './leak-service.ts';
import {
  foundCompany,
  login,
  LyingServer,
  must,
  PASSPHRASE,
  type TestDevice,
} from './lying-server.ts';

// Every command stretches the passphrase again, which is slow on purpose.
vi.setConfig({ testTimeout: 30_000 });

const folder = mkdtempSync(join(tmpdir(), 'besalock-'));
afterAll(() => {
  rmSync(folder, { recursive: true, force: true });
});
const file = (name: string, text?: string) => {
  const path = join(folder, name);
  if (text !== undefined) writeFileSync(path, text);
  return path;
};

const server = new LyingServer();
const storage = new FileStorage(file('device.json'));
let anna: TestDevice;

async function cli(args: string[], answers: string[] = [], options: { terminal?: boolean } = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const waiting = [...answers];
  const code = await run(args, {
    storage,
    ask: { secret: () => Promise.resolve(waiting.shift() ?? '') },
    fetch: server.fetch,
    now: () => server.real.clock.now,
    deviceName: 'cli',
    print: (text) => out.push(text),
    say: (text) => err.push(text),
    terminal: options.terminal ?? false,
  });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

beforeAll(async () => {
  ({ anna } = await foundCompany(server));
  const code = must(await anna.client.setupCode());
  expect(await cli(['list'], [PASSPHRASE])).toMatchObject({ code: 1 });
  expect(await cli(['setup'], [code, PASSPHRASE])).toMatchObject({ code: 0 });
});

test('adds, lists and shows a login', async () => {
  const added = await cli(
    ['add', 'Mail', '--username', 'anna', '--url', 'https://mail.example'],
    [PASSPHRASE, 'pw-1'],
  );
  expect(added).toMatchObject({ code: 0, out: '' });
  expect((await cli(['list', 'mail'], [PASSPHRASE])).out).toBe('Mail\tanna\tPrivate\t');
  expect((await cli(['get', 'mail'], [PASSPHRASE])).out).toBe('pw-1');
  expect((await cli(['get', 'Mail', 'username'], [PASSPHRASE])).out).toBe('anna');
  must(await anna.client.sync());
  expect(anna.client.state().entries).toHaveLength(1);
});

test('needs the passphrase every time and stores no secret of an entry', async () => {
  expect(await cli(['get', 'Mail'], ['wrong'])).toMatchObject({ code: 1, out: '' });
  const stored = readFileSync(join(folder, 'device.json'), 'utf8');
  expect(stored).not.toContain('pw-1');
  expect(stored).not.toContain('mail.example');
  expect(stored).not.toContain(PASSPHRASE);
});

test('works for reading without a connection', async () => {
  server.online = false;
  const shown = await cli(['get', 'Mail'], [PASSPHRASE]);
  expect(shown).toMatchObject({ code: 0, out: 'pw-1' });
  expect(shown.err).toContain('No connection');
  expect(await cli(['add', 'x', '--generate'], [PASSPHRASE])).toMatchObject({ code: 1 });
  server.online = true;
});

test('control characters of an entry never reach the terminal', async () => {
  const vaultId = anna.client.state().vaults[0]?.id ?? '';
  must(await anna.client.saveEntry(vaultId, null, login('Evil\u001b[2J', 'a\u001b]0;x\u0007b')));
  const list = await cli(['list'], [PASSPHRASE], { terminal: true });
  expect(list.out).not.toContain('\u001b');
  const shown = await cli(['get', 'evil'], [PASSPHRASE], { terminal: true });
  expect(shown.out).toBe('a ]0;x b');
});

test('groups: list them, look into them, save into one', async () => {
  const vaultId = anna.client.state().vaults[0]?.id ?? '';
  const social = must(await anna.client.createGroup(vaultId, 'Social sites', null));
  must(await anna.client.createGroup(vaultId, 'Face\u001bbook', social));
  const groups = await cli(['groups'], [PASSPHRASE], { terminal: true });
  expect(groups.out).toContain('Social sites/Face book');
  expect(groups.out).not.toContain('\u001b');
  const add = ['add', 'Page', '--username', 'anna', '--group'];
  expect(await cli([...add, 'Unknown'], [PASSPHRASE, 'pw-9'])).toMatchObject({ code: 1 });
  expect(await cli([...add, 'social sites/face\u001bbook'], [PASSPHRASE, 'pw-9'])).toMatchObject({
    code: 0,
  });
  const inside = await cli(['list', '--group', 'Social sites'], [PASSPHRASE], { terminal: true });
  expect(inside.out.trim().split('\n')).toHaveLength(1);
  expect(inside.out).toMatch(/^Page\tanna\t.+\tSocial sites\/Face book/);
  expect(await cli(['list', '--group', 'No'], [PASSPHRASE])).toMatchObject({ code: 1 });
  must(await anna.client.sync());
  must(await anna.client.deleteGroup(vaultId, social, true));
});

test('imports a table once, exports it encrypted and reads it back', async () => {
  const table = file('table.csv', 'name,username,password\nBank,anna,pw-2\nShop,anna,pw-3\n');
  const first = await cli(['import', table], [PASSPHRASE]);
  expect(first.err).toContain('2 imported, 0 already there, 0 not readable, 0 new groups');
  expect((await cli(['import', table], [PASSPHRASE])).err).toContain('0 imported, 2 already');

  const target = file('all.besalock');
  const secret = 'velvet-Orbit-47-pepper-dune';
  expect(await cli(['export', target], [PASSPHRASE, 'short', 'short'])).toMatchObject({ code: 1 });
  expect(await cli(['export', target], [PASSPHRASE, secret, 'other'])).toMatchObject({ code: 1 });
  expect(await cli(['export', target], [PASSPHRASE, secret, secret])).toMatchObject({ code: 0 });
  expect(await cli(['export', target], [PASSPHRASE, secret, secret])).toMatchObject({ code: 1 });
  expect(readFileSync(target).includes('pw-2')).toBe(false);

  expect(await cli(['import', target], [PASSPHRASE, 'wrong'])).toMatchObject({ code: 1 });
  expect((await cli(['import', target], [PASSPHRASE, secret])).err).toContain('0 imported');
  const vaultId = must(await anna.client.createVault('Copy'));
  must(await anna.client.importFile(vaultId, new Uint8Array(readFileSync(target)), secret));
  const copy = anna.client.state().entries.filter((e) => e.vaultId === vaultId);
  expect(copy.map((e) => e.content.title).sort()).toEqual([
    'Bank',
    'Evil\u001b[2J',
    'Mail',
    'Shop',
  ]);
});

test('an import that breaks off can be repeated without doubles', async () => {
  const other = new LyingServer();
  const { anna: carla } = await foundCompany(other);
  const rows = Array.from({ length: 5 }, (_, i) => `Entry ${i},pw-${i}`).join('\n');
  const table = new TextEncoder().encode(`name,password\n${rows}`);
  const vaultId = carla.client.state().vaults[0]?.id ?? '';
  let writes = 0;
  other.intercept = (path) => {
    if (path.includes('/entries/') && ++writes === 3) {
      other.online = false;
      throw new TypeError('offline');
    }
    return undefined;
  };
  expect((await carla.client.importFile(vaultId, table, '')).ok).toBe(false);
  other.intercept = null;
  other.online = true;
  must(await carla.client.sync());
  expect(must(await carla.client.importFile(vaultId, table, ''))).toMatchObject({ skipped: 0 });
  const titles = carla.client.state().entries.map((e) => e.content.title);
  expect(titles.sort()).toEqual([0, 1, 2, 3, 4].map((i) => `Entry ${i}`));
});

test('security asks Have I Been Pwned only with --online', async () => {
  must(
    await anna.client.saveEntry(
      anna.client.state().vaults[0]?.id ?? '',
      null,
      login('Bad one', 'summer-2019'),
    ),
  );
  const service = new LeakService({ 'summer-2019': 4711 });
  server.leaks = service;
  expect((await cli(['security'], [PASSPHRASE])).out).not.toContain('Compromised');
  expect(service.asked).toEqual([]);
  const asked = await cli(['security', '--online'], [PASSPHRASE]);
  expect(asked.out).toMatch(/Compromised:\tBad one\tfound 4711 times/);
  expect(asked.err).toContain('first five characters');
  const count = service.asked.length;
  // Remembered on this computer, without asking again.
  expect((await cli(['security'], [PASSPHRASE])).out).toContain('Compromised:\tBad one');
  expect(service.asked).toHaveLength(count);
  service.lie = () => new Response('');
  expect((await cli(['security', '--online'], [PASSPHRASE])).err).toContain('could be checked');
  expect((await cli(['security', '--offline'], [PASSPHRASE])).out).not.toContain('Compromised');
});

test('notes: save the text of a file, list and show it', async () => {
  const text = 'Line 1\n\tLine 2 <script>\u001b[2J';
  const add = ['add', 'Alarm system', '--vault', 'Private', '--note'];
  expect(await cli([...add, file('note.txt', text)], [PASSPHRASE])).toMatchObject({ code: 0 });
  expect(await cli([...add, file('no.txt')], [PASSPHRASE])).toMatchObject({ code: 1 });
  const long = await cli([...add, file('long.txt', 'x'.repeat(100_001))], [PASSPHRASE]);
  expect(long).toMatchObject({ code: 1 });
  expect(long.err).toContain('at most 100000 characters');
  expect((await cli(['list', '--notes'], [PASSPHRASE])).out).toBe('Alarm system\t\tPrivate\t');
  // In a pipe the text comes as it is, in a terminal without what could control it.
  expect((await cli(['get', 'alarm'], [PASSPHRASE])).out).toBe(text);
  const shown = await cli(['get', 'alarm'], [PASSPHRASE], { terminal: true });
  expect(shown.out).toBe('Line 1\n Line 2 <script> [2J');
  expect((await cli(['security'], [PASSPHRASE])).out).not.toContain('Alarm');

  const target = file('notes.besalock');
  const secret = 'velvet-Orbit-47-pepper-dune';
  expect(await cli(['export', target], [PASSPHRASE, secret, secret])).toMatchObject({ code: 0 });
  must(await anna.client.sync());
  const vaultId = must(await anna.client.createVault('Notes'));
  must(await anna.client.importFile(vaultId, new Uint8Array(readFileSync(target)), secret));
  const copy = anna.client
    .state()
    .entries.find((e) => e.vaultId === vaultId && e.content.type === 'note');
  expect(copy?.content.notes).toBe(text);
});

test('security, generate, wrong use and forget', async () => {
  expect((await cli(['security'], [PASSPHRASE])).out).toMatch(/\d+ passwords checked/);
  expect((await cli(['generate', '30'])).out).toHaveLength(30);
  for (const wrong of [['generate', '3'], ['nonsense'], ['get'], ['list', '--what']])
    expect(await cli(wrong, [PASSPHRASE])).toMatchObject({ code: 1, out: '' });
  expect(await cli(['forget'], [PASSPHRASE])).toMatchObject({ code: 0 });
  expect(await storage.read()).toBeNull();
});
