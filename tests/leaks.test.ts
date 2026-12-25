import { LEAK_SERVICE } from '@besalock/core';
import { leakHash } from '@besalock/crypto';
import { emptyContent, type EntryContent } from '@besalock/client';
import { beforeEach, describe, expect, test } from 'vitest';
import { LeakService } from './leak-service.ts';
import { entryOf, foundCompany, login, LyingServer, must, TestDevice } from './lying-server.ts';

const DAY = 86_400_000;
const LEAKED = 'summer-2019';
const FINE = 'xK9_unknown-Zebra-77';

const server = new LyingServer();
const founded = foundCompany(server);
let service: LeakService;
let device: TestDevice;
let vaultId: string;
const ids: Record<string, string> = {};

const settled = async (of = device) => {
  // Checks that run by themselves are not waited for by anyone.
  for (let i = 0; i < 50; i++) await new Promise((done) => setTimeout(done, 1));
  await of.client.sync();
};
const leaksOf = (id: string | undefined, of = device) => entryOf(of.client, id ?? '')?.leaks;

beforeEach(async () => {
  const { anna } = await founded;
  vaultId = anna.client.state().vaults[0]?.id ?? '';
  service = new LeakService({ [LEAKED]: 4711, other: 3 });
  server.leaks = service;
  if (Object.keys(ids).length === 0) {
    const card = emptyContent('card', 1);
    const card2: EntryContent = {
      ...card,
      title: 'Card',
      notes: 'note-secret',
      fields: [
        ...card.fields.map((f) => ({ ...f, value: `card-${f.id}` })),
        { id: 'password', kind: 'secret', value: 'card-password', changedAt: 1 },
      ],
    };
    const more = login('Fine', FINE);
    const fields = more.fields.map((f) => (f.id === 'totp' ? { ...f, value: 'JBSWY3DP' } : f));
    const own = { id: 'x1', label: 'PIN', kind: 'secret' as const, value: '4711', changedAt: 1 };
    const save = async (content: EntryContent) =>
      must(await anna.client.saveEntry(vaultId, null, content));
    ids['leaked'] = await save(login('Leaked', LEAKED));
    ids['again'] = await save(login('Again', LEAKED));
    ids['fine'] = await save({ ...more, fields: [...fields, own], notes: 'note-secret' });
    ids['card'] = await save(card2);
    ids['note'] = await save({ ...emptyContent('note', 1), title: 'Note', notes: LEAKED });
  }
  await anna.client.sync();
  device = await anna.copy();
  await device.client.sync();
});

test('nothing is asked before the person has agreed', async () => {
  await settled();
  expect(service.asked).toEqual([]);
  expect(await device.client.checkLeaks()).toEqual({ ok: false, reason: 'not_allowed' });
  expect(leaksOf(ids['leaked'])).toBeNull();
  expect(device.client.state().leakCheck).toEqual({
    on: false,
    since: null,
    open: 0,
    progress: null,
  });
});

test('asks once for each password, sends five characters and nothing else', async () => {
  const before = server.sent.length;
  must(await device.client.setLeakCheck(true));
  must(await device.client.checkLeaks());
  const prefixes = [LEAKED, FINE].map((password) => leakHash(password).slice(0, 5)).sort();
  // The check that starts by itself and "Check now" ran one after the other.
  expect(service.asked).toHaveLength(4);
  expect([...new Set(service.asked.map(({ url }) => url))].sort()).toEqual(
    prefixes.map((prefix) => `${LEAK_SERVICE}/range/${prefix}`),
  );
  for (const { init } of service.asked) {
    expect(init).toMatchObject({
      headers: { 'Add-Padding': 'true' },
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
      cache: 'no-store',
    });
    expect(init?.body).toBeUndefined();
  }
  expect(leaksOf(ids['leaked'])).toBe(4711);
  expect(leaksOf(ids['again'])).toBe(4711);
  expect(leaksOf(ids['fine'])).toBe(0);
  expect(leaksOf(ids['card'])).toBeNull();
  expect(device.client.state().leakCheck).toMatchObject({
    on: true,
    open: 0,
    since: server.real.clock.now,
    progress: null,
  });
  // Our own server learns nothing, and the device stores nothing readable.
  const told = server.sent.slice(before);
  expect(told).not.toMatch(/leak|4711/i);
  for (const password of [LEAKED, FINE]) {
    const hash = leakHash(password);
    for (const text of [told, device.storage.text ?? ''])
      for (const secret of [password, hash, hash.slice(0, 5), hash.toLowerCase()])
        expect(text).not.toContain(secret);
  }
});

test('results stay after locking, belong to one password, and are asked again after a week', async () => {
  must(await device.client.setLeakCheck(true));
  await settled();
  expect(leaksOf(ids['leaked'])).toBe(4711);
  const later = await device.copy();
  service.asked.length = 0;
  await later.client.sync();
  await settled(later);
  expect(service.asked).toEqual([]);
  expect(leaksOf(ids['leaked'], later)).toBe(4711);

  // A changed password loses the result at once and is checked by itself.
  const base = entryOf(later.client, ids['again'] ?? '')?.content;
  if (base === undefined) throw new Error('entry missing');
  const change = (value: string): EntryContent => ({
    ...base,
    fields: base.fields.map((f) => (f.id === 'password' ? { ...f, value } : f)),
  });
  const existing = { id: ids['again'] ?? '', base };
  must(await later.client.saveEntry(vaultId, existing, change('other')));
  await settled(later);
  expect(service.asked).toHaveLength(1);
  expect(leaksOf(ids['again'], later)).toBe(3);
  expect(leaksOf(ids['leaked'], later)).toBe(4711);
  const now = entryOf(later.client, ids['again'] ?? '')?.content;
  if (now === undefined) throw new Error('entry missing');
  must(await later.client.saveEntry(vaultId, { id: ids['again'] ?? '', base: now }, base));

  service.asked.length = 0;
  server.real.clock.now += 6 * DAY;
  await later.client.sync();
  await settled(later);
  expect(service.asked.length).toBeLessThanOrEqual(1);
  service.asked.length = 0;
  server.real.clock.now += 2 * DAY;
  await later.client.sync();
  await settled(later);
  expect(service.asked).toHaveLength(2);
});

test('switching off forgets the results', async () => {
  must(await device.client.setLeakCheck(true));
  must(await device.client.checkLeaks());
  must(await device.client.setLeakCheck(false));
  expect(leaksOf(ids['leaked'])).toBeNull();
  must(await device.client.setLeakCheck(true));
  service.lie = () => new Response('', { status: 503 });
  expect(leaksOf(ids['leaked'])).toBeNull();
});

describe('a faulty answer means "not checked", never "fine"', () => {
  const rest = leakHash(LEAKED).slice(5);
  const cases: [string, NonNullable<LeakService['lie']>][] = [
    ['A44: far too large', (lines) => new Response(`${lines.join('\r\n')}\r\n`.repeat(60))],
    ['empty', () => new Response('')],
    ['a login page of a network', () => new Response('<html>Welcome</html>')],
    ['too short', (lines) => lines.slice(0, 50)],
    ['one bad line', (lines) => [...lines, 'x']],
    ['small letters', (lines) => lines.map((line) => line.toLowerCase())],
    ['a hash twice', (lines) => [...lines, `${rest}:0`, `${rest}:9`]],
    ['no number', (lines) => [...lines.slice(1), `${rest}:-1`]],
    ['a number without end', (lines) => [...lines.slice(1), `${rest}:${'9'.repeat(40)}`]],
    ['an error', (lines) => new Response(lines.join('\r\n'), { status: 500 })],
    ['not text', () => new Response(new Uint8Array(5000).fill(0xff))],
    [
      'offline',
      () => {
        throw new TypeError('offline');
      },
    ],
  ];
  test.each(cases)('%s', async (_name, lie) => {
    service.lie = lie;
    must(await device.client.setLeakCheck(true));
    expect(await device.client.checkLeaks()).toEqual({ ok: false, reason: 'leak_check_failed' });
    expect(leaksOf(ids['leaked'])).toBeNull();
    expect(leaksOf(ids['fine'])).toBeNull();
    expect(device.client.state().leakCheck).toMatchObject({ since: null, open: 2 });
    // Not again and again by itself.
    service.asked.length = 0;
    await device.client.sync();
    await settled();
    expect(service.asked).toEqual([]);
    expect(device.client.state().warnings).toEqual([]);
  });
});

test('a failure keeps what was known before', async () => {
  must(await device.client.setLeakCheck(true));
  must(await device.client.checkLeaks());
  service.lie = () => new Response('');
  expect((await device.client.checkLeaks()).ok).toBe(false);
  expect(leaksOf(ids['leaked'])).toBe(4711);
});

test('A43: a manipulated answer changes a result, but nothing else', async () => {
  // Hides a hit: this cannot be noticed. The entry and the other checks stay as they are.
  service.lie = (lines) => lines.filter((line) => !line.startsWith(leakHash(LEAKED).slice(5)));
  must(await device.client.setLeakCheck(true));
  must(await device.client.checkLeaks());
  expect(leaksOf(ids['leaked'])).toBe(0);
  // Invents one.
  service.lie = (lines, prefix) =>
    leakHash(FINE).startsWith(prefix) ? [...lines, `${leakHash(FINE).slice(5)}:9`] : lines;
  must(await device.client.checkLeaks());
  expect(leaksOf(ids['fine'])).toBe(9);
  expect(entryOf(device.client, ids['fine'] ?? '')?.version).toBe(1);
  // The next honest answer puts both right.
  service.lie = null;
  must(await device.client.checkLeaks());
  expect([leaksOf(ids['leaked']), leaksOf(ids['fine'])]).toEqual([4711, 0]);
});

test('padding with 0 is no hit, and locking stops everything', async () => {
  service.lie = (lines) => [
    ...lines.filter((line) => !line.startsWith(leakHash(LEAKED).slice(5))),
    `${leakHash(LEAKED).slice(5)}:0`,
  ];
  must(await device.client.setLeakCheck(true));
  must(await device.client.checkLeaks());
  expect(leaksOf(ids['leaked'])).toBe(0);
  const running = device.client.checkLeaks();
  await device.client.lock();
  expect((await running).ok).toBe(false);
  expect(device.client.state().leakCheck.on).toBe(false);
});

test('changed notes on the device are dropped, and nothing counts as checked', async () => {
  must(await device.client.setLeakCheck(true));
  must(await device.client.checkLeaks());
  const saved = JSON.parse(device.storage.text ?? '') as { leaks: string };
  const at = 100;
  const flipped = saved.leaks[at] === 'A' ? 'B' : 'A';
  saved.leaks = saved.leaks.slice(0, at) + flipped + saved.leaks.slice(at + 1);
  device.storage.text = JSON.stringify(saved);
  const next = await device.copy();
  expect(next.client.state().status).toBe('unlocked');
  expect(next.client.state().leakCheck.on).toBe(false);
  expect(leaksOf(ids['leaked'], next)).toBeNull();
});
