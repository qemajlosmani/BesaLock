import { expect, test, type Page } from '@playwright/test';
import { PASSPHRASE, startServer } from './server.ts';
import { area, choose, importTable, setUp } from './web.ts';

test.describe.configure({ mode: 'serial' });
let server: Awaited<ReturnType<typeof startServer>>;
let page: Page;
const errors: string[] = [];
const TABLE = `folder,name,url,username,password
Marketplaces/Amazon,Amazon seller,https://a.example,shop@example.com,vR7#kPq2mWx9-TzL4bNc
Marketplaces/Amazon,Amazon ads,https://ads.example,shop@example.com,hK3-wQz8!tRbV5mYx2Ps
Marketplaces/Otto,Otto Market,https://o.example,shop,bL9+dGs4_nVc7@JkR2wM
,Office Wi-Fi,,office,nW4!pRt7-kLm2_xQz9vB
`;
test.beforeAll(async ({ browser }) => {
  server = await startServer(18818);
  page = await setUp(browser, server, errors);
  await page.setViewportSize({ width: 1366, height: 768 });
  await importTable(page, TABLE, 4);
  await area(page, 'All entries');
});
test.afterAll(() => server.stop());

const menu = () => page.locator('#bl-menu');
const line = (name: string) => menu().getByRole('link', { name: new RegExp(`^${name}`) });
const rows = () => page.locator('bl-entry-list li');
const dialog = () => page.locator('dialog[open]');
const actions = async (group: string, action: string) => {
  await line(group).hover();
  await menu()
    .getByRole('button', { name: `Actions for the group ${group}` })
    .click();
  await page.locator('#bl-group-menu').getByRole('button', { name: action }).click();
};
const shot = (name: string) => page.screenshot({ path: test.info().outputPath(`${name}.png`) });

test('imported folders are groups that open, close and count', async () => {
  await expect(line('Marketplaces')).toContainText('3');
  await expect(line('Amazon')).toHaveCount(0);
  await menu().getByRole('button', { name: 'Groups in Marketplaces' }).click();
  await expect(line('Amazon')).toContainText('2');
  await line('Marketplaces').click();
  await expect(rows()).toHaveCount(3);
  await page.getByLabel('Show entries of subgroups').uncheck();
  await expect(rows()).toHaveCount(0);
  await expect(page.getByText('No entries in this group yet.')).toBeVisible();
  await expect(line('Marketplaces')).toContainText('0');
  await page.getByLabel('Show entries of subgroups').check();
  await shot('tree');
});

test('with the keyboard only: new group, rename, move', async () => {
  const add = menu().getByRole('button', { name: 'New group in Private' });
  await add.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Name of the group')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Enter a name.')).toBeVisible();
  await page.keyboard.type('Social');
  await shot('new');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Social', exact: true })).toBeVisible();
  await expect(add).toBeFocused();

  const more = menu().getByRole('button', { name: 'Actions for the group Social' });
  await more.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'New group inside' })).toBeFocused();
  await shot('menu');
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Social sites');
  await page.keyboard.press('Enter');
  await expect(line('Social sites')).toBeVisible();

  await actions('Social sites', 'Move…');
  await choose(dialog(), 'New place', 'Marketplaces / Otto');
  await dialog().getByRole('button', { name: 'Move' }).click();
  await expect(dialog()).toHaveCount(0);
  await expect(page.getByText('Social sites is now in Otto')).toBeAttached();
  await expect(page.locator('h1 >> visible=true')).toHaveText('Social sites');
  await expect(page.getByText('Private / Marketplaces / Otto')).toBeVisible();
  // Into itself is not offered.
  await actions('Marketplaces', 'Move…');
  await page.getByRole('combobox', { name: 'New place' }).click();
  await expect(page.getByRole('option')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await dialog().getByRole('button', { name: 'Cancel' }).click();
});

test('drag and drop: entries into groups, groups into groups, never into themselves', async () => {
  await area(page, 'All entries');
  await rows().filter({ hasText: 'Office Wi-Fi' }).dragTo(line('Social sites'));
  await expect(line('Social sites')).toContainText('1');
  await expect(page.getByText('Entries moved to Social sites: 1')).toBeAttached();

  await line('Social sites').dragTo(line('Private'));
  await expect(page.getByText('Social sites is now in Private')).toBeAttached();
  await line('Marketplaces').dragTo(line('Otto'));
  await expect(page.getByRole('button', { name: 'Groups in Marketplaces' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Groups in Otto' })).toHaveCount(0);

  // All picked entries travel together.
  await line('Amazon').click();
  await page.getByRole('button', { name: 'Select' }).click();
  await page.getByRole('button', { name: 'Select all' }).click();
  await rows().first().dragTo(line('Otto'));
  await expect(line('Otto')).toContainText('3');
});

test('another vault is a step of its own and says who gains access', async () => {
  await area(page, 'People');
  await page.locator('#bl-new-vault').fill('Office');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Office' })).toBeVisible();
  await area(page, 'All entries');
  await rows().filter({ hasText: 'Amazon ads' }).dragTo(line('Office'));
  await expect(dialog().getByText('Nobody new gets access.')).toBeVisible();
  await shot('vault');
  await dialog().getByRole('button', { name: 'Cancel' }).click();
  await line('Otto').click();
  await expect(rows()).toHaveCount(3);
});

test('the open groups are remembered on this device, their names are not', async () => {
  await page.reload();
  await page.locator('#bl-passphrase').fill(PASSPHRASE);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(line('Otto')).toBeVisible();
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }));
  expect(stored).not.toMatch(/Otto|Marketplaces/);
  await page.emulateMedia({ colorScheme: 'dark' });
  await line('Marketplaces').click();
  await shot('dark');
  await page.emulateMedia({ colorScheme: 'light' });
});

test('a new entry starts in the chosen group', async () => {
  await line('Otto').click();
  await page.getByRole('button', { name: 'New entry' }).click();
  await page.getByLabel('Title').fill('Otto returns');
  await expect(page.locator('bl-entry-form').getByText('Marketplaces / Otto')).toBeVisible();
  await shot('form');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(rows()).toHaveCount(4);
});

test('deleting a group keeps its entries unless the person chooses otherwise', async () => {
  await actions('Otto', 'Delete group');
  await shot('delete');
  await expect(dialog().getByLabel('Keep them and move them up to Marketplaces')).toBeChecked();
  await dialog().getByRole('button', { name: 'Delete group' }).click();
  await expect(line('Otto')).toHaveCount(0);
  await expect(rows()).toHaveCount(4);
  await expect(line('Marketplaces')).toBeFocused();

  await actions('Social sites', 'Delete group');
  await dialog().getByLabel('Delete everything inside as well').check();
  await expect(dialog().getByText('deleted for everyone in this vault: 1.')).toBeVisible();
  await shot('delete-all');
  await dialog().getByRole('button', { name: 'Delete everything' }).click();
  await expect(line('Social sites')).toHaveCount(0);
  await area(page, 'All entries');
  await expect(rows().filter({ hasText: 'Office Wi-Fi' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('on a phone the tree is part of the overview', async () => {
  await page.setViewportSize({ width: 390, height: 780 });
  await page.getByRole('button', { name: 'Vaults', exact: true }).click();
  await shot('phone');
  await line('Marketplaces').click();
  await expect(rows()).toHaveCount(4);
  await shot('phone-list');
});
