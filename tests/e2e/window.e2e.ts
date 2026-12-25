import { expect, test, type Page } from '@playwright/test';
import { startServer } from './server.ts';
import { area, choose, entryMenu, importTable, pick, setUp, vault } from './web.ts';

let server: Awaited<ReturnType<typeof startServer>>;
let page: Page;
const errors: string[] = [];
const TABLE = `name,url,username,password
Mail,https://mail.example,anna@example.com,vR7#kPq2mWx9-TzL4bNc
Hosting,https://hosting.example,admin,hK3-wQz8!tRbV5mYx2Ps
Parts supplier,https://parts.example,workshop,Teile-1234
Office Wi-Fi,,office,Teile-1234
Travel portal,https://travel.example,anna,sommer2023
Accounting,https://accounting.example,anna,bL9+dGs4_nVc7@JkR2wM
`;
test.beforeAll(async ({ browser }) => {
  server = await startServer(18815);
  page = await setUp(browser, server, errors);
  await page.setViewportSize({ width: 1366, height: 768 });
  await importTable(page, TABLE, 6);
  await area(page, 'All entries');
});
test.afterAll(() => server.stop());
const bar = () => page.getByRole('navigation', { name: /^(Areas|Bereiche)$/ });
const row = (name: string) => page.locator('bl-entry-list').getByRole('button', { name });

test('four areas: bar, vaults, list and details', async () => {
  await expect(page.getByText('No entry selected')).toBeVisible();
  const widths = await page.evaluate(() =>
    ['.bar', 'bl-sidebar', 'section.list'].map(
      (part) => document.querySelector(part)?.getBoundingClientRect().width,
    ),
  );
  expect(widths[0]).toBeCloseTo(88, -1);
  expect(widths[1]).toBeCloseTo(232, -1);
  expect(widths[2]).toBeCloseTo(340, -1);
  await page.screenshot({ path: test.info().outputPath('empty.png') });
  await row('Parts supplier').click();
  await expect(page.getByText('used in 2 entries')).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('laptop.png') });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.screenshot({ path: test.info().outputPath('dark.png') });
  await page.emulateMedia({ colorScheme: 'light' });
});

test('favourites and the password review show the right entries', async () => {
  await row('Mail').click();
  await page.getByRole('button', { name: 'Add to favourites' }).click();
  await expect(page.getByRole('button', { name: 'Remove from favourites' })).toBeVisible();
  await area(page, 'Favourites');
  await expect(page.locator('bl-entry-list li')).toHaveCount(1);
  await expect(row('Mail')).toBeVisible();

  await expect(bar().getByRole('link', { name: 'Review 3', exact: true })).toBeVisible();
  await area(page, 'Review');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Password review');
  await expect(page.locator('bl-entry-list li')).toHaveCount(3);
  // Every entry says why it is here, and one reason can be chosen.
  await expect(row('Office Wi-Fi')).toContainText('Used in 2 entries');
  await page.screenshot({ path: test.info().outputPath('review.png') });
  await choose(page, 'Reason', 'Weak');
  await expect(page.locator('bl-entry-list li')).not.toHaveCount(3);
  await expect(page.locator('bl-entry-list li').first()).toContainText('Weak');
  await choose(page, 'Reason', 'All reasons');
  await expect(page.locator('bl-entry-list li')).toHaveCount(3);
  // A new password takes the entry off the list, and its twin is no longer used twice.
  await row('Parts supplier').click();
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.locator('#bl-field-password').fill('nW4!pRt7-kLm2_xQz9vB');
  await page.getByRole('button', { name: 'Save' }).click();
  // The list is back when the entry is saved.
  await expect(page.locator('#bl-title')).toHaveCount(0);
  await expect(row('Parts supplier')).toHaveCount(0);
});

test('"/" searches, and several entries are chosen at once', async () => {
  await area(page, 'All entries');
  await page.locator('body').press('/');
  await expect(page.locator('#bl-search')).toBeFocused();
  await page.keyboard.type('anna');
  await expect(page.locator('bl-entry-list li')).toHaveCount(3);
  await page.getByRole('button', { name: 'Select', exact: true }).click();
  await page.getByRole('button', { name: 'Select all' }).click();
  await expect(page.getByText('3 selected')).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('select.png') });
  await page.getByRole('button', { name: 'Add to favourites' }).click();
  await area(page, 'Favourites');
  await expect(page.locator('bl-entry-list li')).toHaveCount(3);
});

test('moving to another vault says who gains access', async () => {
  await area(page, 'People');
  await page.locator('#bl-new-vault').fill('Office');
  await page.locator('form:has(#bl-new-vault) button').click();
  await area(page, 'All entries');
  await row('Hosting').click();
  await entryMenu(page, 'Move');
  await page.getByRole('button', { name: 'Move to another vault' }).click();
  await expect(page.getByText('Nobody new gets access.')).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('move.png') });
  await page.getByRole('button', { name: 'Move and change access' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await vault(page, 'Office');
  await expect(row('Hosting')).toBeVisible();
});

test('every area has its name below its icon, and none is cut off', async () => {
  for (const language of ['Deutsch', 'English']) {
    await area(page, language === 'Deutsch' ? 'Settings' : 'Einstellungen');
    await pick(page, language === 'Deutsch' ? 'Language' : 'Sprache', language);
    for (const [width, height, count] of [
      [1366, 900, 13],
      [1024, 420, 13],
      [390, 700, 5],
    ] as const) {
      await page.setViewportSize({ width, height });
      await expect(page.locator('.bar .tool')).toHaveCount(count);
      const tools = await page.locator('.bar .tool').evaluateAll((all) =>
        all.map((tool) => {
          const icon = tool.firstElementChild?.getBoundingClientRect();
          const name = tool.querySelector<HTMLElement>('.name');
          const text = document.createRange();
          text.selectNodeContents(name ?? tool);
          const [box, own] = [text.getBoundingClientRect(), tool.getBoundingClientRect()];
          return {
            name: name?.innerText,
            below: icon !== undefined && box.top >= icon.bottom,
            // On a low screen a scrollbar takes 11 pixels, which this browser hides.
            inside: own.width - box.width >= (innerHeight < 500 ? 11 : 0),
            // Only between words, never inside one.
            lines: text.getClientRects().length <= (name?.innerText.split(' ').length ?? 0),
          };
        }),
      );
      for (const tool of tools)
        expect(tool).toEqual({ name: tool.name, below: true, inside: true, lines: true });
      await page.screenshot({ path: test.info().outputPath(`${language}-${width}.png`) });
      if (count === 5) continue;
      // What is at the bottom stays there, and the last area can be reached.
      const lock = bar().getByRole('button', { name: /^(Lock|Sperren)$/ });
      await expect(lock).toBeInViewport({ ratio: 1 });
      await lock.focus();
      await page.keyboard.press('Shift+Tab');
      await expect(bar().getByRole('link', { name: /^(Settings|Einstellungen)$/ })).toBeInViewport({
        ratio: 1,
      });
    }
  }
  await page.setViewportSize({ width: 1366, height: 768 });
});

test('"Vaults" closes and opens the column, and the browser remembers it', async () => {
  const vaults = bar().getByRole('button', { name: 'Vaults' });
  await area(page, 'All entries');
  await expect(vaults).toHaveAttribute('aria-expanded', 'true');
  await vaults.press('Enter');
  await expect(vaults).toHaveAttribute('aria-expanded', 'false');
  await expect(vaults).toBeFocused();
  await expect(page.locator('#bl-menu')).toBeHidden();
  await page.screenshot({ path: test.info().outputPath('closed.png') });
  expect(await page.evaluate(() => localStorage.getItem('besalock.vaults'))).toBe('no');
  // From a page without vaults it leads to them.
  await area(page, 'Generator');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Password generator');
  await expect(vaults).toHaveAttribute('aria-expanded', 'false');
  await vaults.click();
  await expect(page.locator('#bl-menu')).toBeVisible();
  await expect(page.locator('#bl-search')).toBeVisible();
});

test('a phone shows one area at a time, with ways back', async () => {
  await area(page, 'All entries');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('#bl-menu')).toBeHidden();
  await page.screenshot({ path: test.info().outputPath('phone-list.png') });
  await row('Mail').click();
  await expect(page.locator('#bl-search')).toBeHidden();
  await page.screenshot({ path: test.info().outputPath('phone-entry.png') });
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Back to the vaults' })).toHaveCount(0);
  await bar().getByRole('button', { name: 'Vaults' }).click();
  await expect(page.locator('#bl-search')).toBeHidden();
  await expect(bar().locator('.active')).toHaveText('Vaults');
  await page.screenshot({ path: test.info().outputPath('phone-overview.png') });
  await vault(page, 'Office');
  await expect(row('Hosting')).toBeVisible();
  await page.getByRole('button', { name: 'Back to the vaults' }).click();
  await expect(page.locator('#bl-menu')).toBeVisible();
  // Five in the bar, the others behind "More", and nothing in both.
  await expect(bar().locator('li')).toHaveCount(5);
  await bar().getByRole('button', { name: 'More' }).click();
  await expect(page.locator('#bl-more li')).toHaveCount(8);
  await page.screenshot({ path: test.info().outputPath('phone-more.png') });
  await page.keyboard.press('Escape');
  await area(page, 'Security');
  await expect(page.locator('#bl-more')).toBeHidden();
  await expect(page.locator('#bl-menu')).toBeHidden();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Security overview');
  // Nothing may be wider than the screen.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  expect(errors).toEqual([]);
});
