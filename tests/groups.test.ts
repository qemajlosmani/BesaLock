import { emptyContent, storedContent } from '@besalock/core';
import { beforeAll, expect, test } from 'vitest';
import {
  addPerson,
  BEN,
  entryOf,
  foundCompany,
  login,
  LyingServer,
  must,
  TestDevice,
} from './lying-server.ts';

const server = new LyingServer();
let anna: TestDevice;
let vaultId: string;
beforeAll(async () => {
  ({ anna } = await foundCompany(server));
  vaultId = anna.client.state().vaults[0]?.id ?? '';
});
const paths = (device: TestDevice, vault = vaultId) =>
  device.client
    .state()
    .groups.filter((group) => group.vaultId === vault)
    .map((group) => group.path.join('/'));
const save = async (title: string, groupId: string | null = null, vault = vaultId) =>
  must(await anna.client.saveEntry(vault, null, { ...login(title, `pw-${title}`), groupId }));
const group = async (name: string, parentId: string | null = null, vault = vaultId) =>
  must(await anna.client.createGroup(vault, name, parentId));

test('groups keep entries sorted, and the server never sees their names', async () => {
  const social = await group('Social-Sites');
  const facebook = await group('Facebook-Group', social);
  const id = await save('Page', facebook);
  expect(paths(anna)).toEqual(['Social-Sites', 'Social-Sites/Facebook-Group']);

  const second = await anna.copy();
  must(await second.client.sync());
  expect(paths(second)).toEqual(paths(anna));
  expect(entryOf(second.client, id)?.groupId).toBe(facebook);
  expect(second.client.state().entries.some((e) => e.id === social)).toBe(false);
  expect(server.sent).not.toMatch(/Social-Sites|Facebook-Group/);

  must(await second.client.changeGroup(vaultId, facebook, { name: 'Renamed', parentId: null }));
  must(await anna.client.sync());
  expect(paths(anna)).toEqual(['Renamed', 'Social-Sites']);
  must(await anna.client.deleteGroup(vaultId, facebook, true));
  must(await anna.client.deleteGroup(vaultId, social, false));
  expect(entryOf(anna.client, id)).toBeUndefined();
});

test('two devices move A into B and B into A: the same tree on both, nothing is lost', async () => {
  const [a, b] = [await group('A'), await group('B')];
  const entry = await save('Inside', b);
  const second = await anna.copy();
  must(await second.client.sync());
  must(await anna.client.changeGroup(vaultId, a, { parentId: b }));
  // The second device does not know yet and changes the other group.
  must(await second.client.changeGroup(vaultId, b, { parentId: a }));
  must(await anna.client.sync());
  expect(paths(anna)).toEqual(paths(second));
  expect(paths(anna)).toHaveLength(2);
  expect(entryOf(anna.client, entry)?.groupId).toBe(b);
  // And it can be put right by hand.
  must(await anna.client.changeGroup(vaultId, a, { parentId: null }));
  must(await anna.client.changeGroup(vaultId, b, { parentId: null }));
  expect(paths(anna)).toEqual(['A', 'B']);
  expect(await anna.client.changeGroup(vaultId, a, { parentId: a })).toEqual({
    ok: false,
    reason: 'group_place',
  });
});

test('two devices rename a group: one name wins, the other one can be found', async () => {
  const id = await group('Old');
  const second = await anna.copy();
  must(await second.client.sync());
  must(await anna.client.changeGroup(vaultId, id, { name: 'First' }));
  must(await second.client.changeGroup(vaultId, id, { name: 'Second' }));
  expect(second.client.state().groups.find((g) => g.id === id)).toMatchObject({
    name: 'Second',
    earlierNames: ['First'],
  });
});

test('deleting a group moves its content up, also what another device puts in meanwhile', async () => {
  const outer = await group('Outer');
  const inner = await group('Inner', outer);
  const below = await group('Below', inner);
  const entry = await save('Safe', inner);
  const late = await save('Late');
  const second = await anna.copy();
  must(await second.client.sync());
  must(await anna.client.deleteGroup(vaultId, inner, false));
  expect(entryOf(anna.client, entry)?.groupId).toBe(outer);
  expect(anna.client.state().groups.find((g) => g.id === below)?.parentId).toBe(outer);

  must(await second.client.moveEntries(vaultId, [late], inner));
  must(await anna.client.sync());
  expect(entryOf(anna.client, late)).toMatchObject({ groupId: null, content: { title: 'Late' } });
});

test('moving to another vault gives the new members access and takes it from the others', async () => {
  const { device: ben, id: benId } = await addPerson(server, anna, BEN);
  const office = must(await anna.client.createVault('Office'));
  must(await anna.client.setMember(office, benId, 'reader'));
  const target = await group('Shared', null, office);
  const id = await save('Moving');
  must(await anna.client.setFavourite([id], true));
  must(await anna.client.moveToVault(vaultId, [id], { vaultId: office, groupId: target }));

  const found = anna.client.state().entries.filter((e) => e.content.title === 'Moving');
  expect(found).toMatchObject([{ vaultId: office, groupId: target, favourite: true }]);
  must(await ben.client.sync());
  const seen = ben.client.state().entries.find((e) => e.content.title === 'Moving');
  // Favourites are personal: Ben neither has the mark nor sees Anna's list.
  expect(seen).toMatchObject({ vaultId: office, favourite: false, editable: false });
  const newId = found[0]?.id ?? '';
  expect(await ben.client.moveToVault(office, [newId], { vaultId: '', groupId: null })).toEqual({
    ok: false,
    reason: 'not_found',
  });
  expect(await ben.client.createGroup(office, 'Mine', null)).toEqual({
    ok: false,
    reason: 'not_allowed',
  });
  // A reader can still mark a shared entry, because the list is in Ben's own vault.
  must(await ben.client.setFavourite([newId], true));
  expect(ben.client.state().entries.find((e) => e.id === newId)?.favourite).toBe(true);
  // A group belongs to one vault.
  expect(await anna.client.moveEntries(vaultId, [], target)).toEqual({
    ok: false,
    reason: 'not_found',
  });
});

test('the original stays when somebody changed it while it was being moved', async () => {
  const office = anna.client.state().vaults.find((v) => v.name === 'Office')?.id ?? '';
  const id = await save('Contested');
  const second = await anna.copy();
  must(await second.client.sync());
  const base = entryOf(second.client, id)?.content ?? emptyContent('login', 0);
  must(await second.client.saveEntry(vaultId, { id, base }, { ...base, notes: 'newer' }));
  const moved = await anna.client.moveToVault(vaultId, [id], { vaultId: office, groupId: null });
  expect(moved).toEqual({ ok: false, reason: 'conflict' });
  const left = anna.client.state().entries.filter((e) => e.content.title === 'Contested');
  expect(left).toMatchObject([{ vaultId, content: { notes: 'newer' } }]);
});

test('favourites are the same on every device', async () => {
  const [one, two] = [await save('One'), await save('Two')];
  const second = await anna.copy();
  must(await second.client.sync());
  must(await anna.client.setFavourite([one], true));
  must(await second.client.setFavourite([two], true));
  must(await anna.client.sync());
  for (const id of [one, two]) expect(entryOf(anna.client, id)?.favourite).toBe(true);
  must(await anna.client.setFavourite([one], false));
  must(await second.client.sync());
  expect(entryOf(second.client, one)?.favourite).toBe(false);
  expect(entryOf(second.client, two)?.favourite).toBe(true);
});

test('several entries go at once', async () => {
  const ids = [await save('X1'), await save('X2')];
  must(await anna.client.deleteEntries(vaultId, ids));
  expect(ids.map((id) => entryOf(anna.client, id))).toEqual([undefined, undefined]);
  expect(storedContent.safeParse({}).success).toBe(false);
});

test('import creates the groups once, and an export brings them back', async () => {
  const target = must(await anna.client.createVault('Imported'));
  const table = (rows: string) =>
    new TextEncoder().encode(`folder,name,username,password\n${rows}`);
  const rows = 'Shops/Amazon,Order,anna,pw-1\nShops/Otto,Order 2,anna,pw-2\n,Loose,anna,pw-3\n';
  const preview = must(await anna.client.previewImport(target, table(rows), ''));
  expect(preview).toMatchObject({ entries: 3, groups: 3 });
  expect(paths(anna, target)).toEqual([]);
  must(await anna.client.importFile(target, table(rows), ''));
  expect(paths(anna, target)).toEqual(['Shops', 'Shops/Amazon', 'Shops/Otto']);
  const again = must(await anna.client.importFile(target, table(rows), ''));
  expect(again).toMatchObject({ entries: 0, groups: 0, present: 3 });
  // Existing groups are used, not doubled.
  must(await anna.client.importFile(target, table('Shops,Fourth,anna,pw-4'), ''));
  must(await anna.client.createGroup(target, 'Empty', null));

  const passphrase = 'velvet-Orbit-47-pepper-dune';
  const file = must(await anna.client.exportFile(passphrase));
  expect(server.sent).not.toContain('Amazon');
  const copy = must(await anna.client.createVault('Copy'));
  must(await anna.client.importFile(copy, file, passphrase));
  expect(paths(anna, copy)).toEqual(expect.arrayContaining([...paths(anna, target), 'Empty']));
  const { entries, groups } = anna.client.state();
  const order = entries.find((e) => e.vaultId === copy && e.content.title === 'Order');
  expect(groups.find((g) => g.id === order?.groupId)?.path).toEqual(['Shops', 'Amazon']);
}, 60_000);
