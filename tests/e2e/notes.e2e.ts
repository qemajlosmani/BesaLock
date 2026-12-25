import { expect, test, type Page } from '@playwright/test';
import { foundInWebApp, setUpExtension, startBrowser } from './extension.ts';
import { PASSPHRASE, startServer } from './server.ts';
import { area, pick, saveKit, vault, watch } from './web.ts';

const PORT = 18871;
const LONG = `First line
  indented, and an address: https://docs.example/a?b=1, end.
<script>window.evil = 1</script><img src=x onerror="window.evil = 1"><b>bold</b>
javascript:window.evil=1 and https://bank.example@evil.example/

Last line`;

test.describe.configure({ mode: 'serial' });
let server: Awaited<ReturnType<typeof startServer>>;
let edge: Awaited<ReturnType<typeof startBrowser>>;
let page: Page;
let code: string;
const errors: string[] = [];
test.beforeAll(async () => {
  server = await startServer(PORT);
  edge = await startBrowser();
  await edge.browser.grantPermissions(['clipboard-read', 'clipboard-write'], {
    origin: server.origin,
  });
  page = watch(await edge.browser.newPage(), errors);
  await page.setViewportSize({ width: 1366, height: 820 });
  code = await foundInWebApp(page, server);
  await saveKit(page);
});
test.afterAll(async () => {
  await edge.stop();
  await server.stop();
});
const shot = (name: string) => page.screenshot({ path: test.info().outputPath(`${name}.png`) });
const row = (name: string) => page.locator('bl-entry-list').getByRole('button', { name });
const text = () => page.locator('bl-linked-text');
const note = async (title: string, content: string) => {
  await area(page, 'Notes');
  await page.getByRole('button', { name: 'New note' }).click();
  await page.getByLabel('Title').fill(title);
  await page.locator('#bl-notes').fill(content);
};
const press = () => page.getByRole('button', { name: 'Save' }).click();
const save = async () => {
  await press();
  await expect(page.locator('#bl-notes')).toHaveCount(0);
};

test('A45 A46 a note is shown exactly as it was written, and never as a page', async () => {
  await area(page, 'Notes');
  await expect(page.getByText('No notes yet. Write the first one.')).toBeVisible();
  await shot('empty');
  await note('Alarm system', LONG);
  await expect(page.getByText('Plain text, up to 100,000 characters.')).toBeVisible();
  await shot('form');
  await save();
  await expect(page.getByRole('heading', { name: 'Alarm system' })).toBeVisible();
  expect(
    await text().evaluate((e) => {
      const copy = e.cloneNode(true) as HTMLElement;
      for (const hint of copy.querySelectorAll('.sr-only')) hint.remove();
      return copy.textContent;
    }),
  ).toBe(LONG);
  await expect(text().locator('script, img, b')).toHaveCount(0);
  expect(await page.evaluate(() => 'evil' in window)).toBe(false);
  const link = text().getByRole('link');
  await expect(link).toHaveCount(1);
  await expect(link).toHaveAttribute('href', 'https://docs.example/a?b=1');
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(link).toHaveAttribute('target', '_blank');
  await shot('detail');
  await page.getByRole('button', { name: 'Copy Text' }).click();
  // Windows gives line breaks back in its own way.
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied.replaceAll('\r\n', '\n')).toBe(LONG);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForTimeout(300);
  await shot('detail-dark');
  await page.emulateMedia({ colorScheme: 'light' });
});

test('a hidden note opens with a click, and the next one starts closed', async () => {
  await note('Safe code', 'behind the picture');
  await page.getByLabel('Hide the text until I click it').check();
  await save();
  await note('Garage', 'under the stone');
  await page.getByLabel('Hide the text until I click it').check();
  await save();
  await expect(text()).toHaveCount(0);
  await expect(page.getByText('This text is hidden.')).toBeVisible();
  await expect(page.getByText('under the stone')).toHaveCount(0);
  await shot('hidden');
  await page.getByText('This text is hidden.').click();
  await expect(text()).toHaveText('under the stone');
  await row('Safe code').click();
  await expect(page.getByText('This text is hidden.')).toBeVisible();
  await expect(page.getByText('behind the picture')).toHaveCount(0);

  // The search looks into open notes only.
  await page.locator('#bl-search').fill('last line');
  await expect(page.locator('bl-entry-list li')).toHaveCount(1);
  await page.locator('#bl-search').fill('picture');
  await expect(page.getByText('Nothing matches your search.')).toBeVisible();
  await page.locator('#bl-search').fill('');
});

test('A47 a text over the limit is not cut off and not saved', async () => {
  await note('Long', 'x'.repeat(95_000));
  await expect(page.getByText('95,000 of 100,000 characters')).toBeVisible();
  await page.locator('#bl-notes').fill('x'.repeat(100_001));
  await expect(page.getByText('Too long: 100,001 of 100,000 characters.')).toBeVisible();
  await press();
  await expect(page.locator('#bl-notes')).toBeFocused();
  await shot('too-long');
  expect((await page.locator('#bl-notes').inputValue()).length).toBe(100_001);

  // Leaving asks first, wherever the click goes.
  for (const leave of [
    () => area(page, 'All entries'),
    () => vault(page, 'Private'),
    () => page.getByRole('button', { name: 'Cancel' }).click(),
  ]) {
    await leave();
    const question = page.locator('bl-confirm');
    await expect(question.getByText('Discard your changes?')).toBeVisible();
    await question.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.locator('#bl-notes')).toBeVisible();
  }
  await area(page, 'All entries');
  await page.locator('bl-confirm').getByRole('button', { name: 'Discard' }).click();
  await expect(page.locator('#bl-notes')).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('All entries');
});

test('somebody else changes the note meanwhile: both texts stay, and it is said', async ({
  browser,
}) => {
  const other = watch(await (await browser.newContext()).newPage(), errors);
  await other.goto(server.origin);
  await other.getByRole('button', { name: 'This device' }).click();
  await other.locator('[name=setupCode]').fill(code);
  await other.locator('#bl-passphrase').fill(PASSPHRASE);
  await other.keyboard.press('Enter');
  await area(page, 'Notes');
  await row('Garage').click();
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.locator('#bl-notes').fill('from the first window');
  await area(other, 'Notes');
  await other.locator('bl-entry-list').getByRole('button', { name: 'Garage' }).click();
  await other.getByRole('button', { name: 'Edit' }).click();
  await other.locator('#bl-notes').fill('from the second device');
  await other.getByRole('button', { name: 'Save' }).click();
  await expect(other.getByText('This text is hidden.')).toBeVisible();
  await other.close();
  await save();
  await expect(page.getByText('Nothing is lost')).toBeVisible();
  await page.getByText('Earlier values', { exact: true }).click();
  await page
    .getByRole('button', { name: /^Show Text,/ })
    .first()
    .click();
  await expect(page.locator('bl-card', { hasText: 'Earlier values' })).toContainText(
    /from the second device|under the stone/,
  );
  await shot('joined');
  await page.getByText('This text is hidden.').click();
  await expect(text()).toHaveText('from the first window');
});
test('notes on a phone and in German', async () => {
  await area(page, 'Notes');
  await page.setViewportSize({ width: 390, height: 844 });
  await shot('phone-list');
  await row('Alarm system').click();
  await expect(text()).toBeVisible();
  await shot('phone-note');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole('button', { name: 'Edit' }).click();
  await shot('phone-form');
  await page.setViewportSize({ width: 1366, height: 820 });
  await area(page, 'Settings');
  await pick(page, 'Language', 'Deutsch');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Einstellungen');
  await area(page, 'Notizen');
  await page.getByRole('button', { name: 'Neue Notiz' }).click();
  await shot('german');
  await area(page, 'Einstellungen');
  await pick(page, 'Sprache', 'English');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Settings');
  expect(errors).toEqual([]);
});

test('the extension finds, shows and copies notes, and never fills them in', async () => {
  const popup = watch(await edge.browser.newPage(), errors);
  await popup.setViewportSize({ width: 384, height: 600 });
  await setUpExtension(popup, edge.popupUrl, code);
  await popup.goto(edge.popupUrl);
  await popup.locator('#bl-search').fill('indented');
  await popup.getByRole('button', { name: /^Alarm system/ }).click();
  await expect(popup.locator('bl-linked-text')).toContainText('Last line');
  await expect(popup.locator('bl-linked-text').locator('script, img, b')).toHaveCount(0);
  await expect(popup.getByRole('button', { name: 'Copy Text' })).toBeVisible();
  await expect(popup.getByRole('button', { name: /^Fill/ })).toHaveCount(0);
  await popup.screenshot({ path: test.info().outputPath('popup.png') });
  // A page behind another one draws only once a second.
  await popup.close();
  expect(errors).toEqual([]);
});

test('earlier values can be deleted one by one or all together, after a question', async () => {
  await note('Gate', 'first text');
  await save();
  for (const text of ['second text', 'third text', 'fourth text']) {
    await page.getByRole('button', { name: 'Edit' }).click();
    await page.locator('#bl-notes').fill(text);
    await save();
  }
  const earlier = page.locator('bl-card', { hasText: 'Earlier values' });
  await earlier.getByRole('button', { name: 'Earlier values', exact: true }).click();
  const one = earlier.getByRole('button', { name: 'Delete Text' });
  await expect(one).toHaveCount(3);
  await shot('earlier');
  const question = page.locator('bl-confirm');
  await one.first().click();
  await expect(question.getByText('exported before still contain it')).toBeVisible();
  await shot('earlier-question');
  await question.getByRole('button', { name: 'Cancel' }).click();
  await expect(one).toHaveCount(3);
  await one.first().click();
  await question.getByRole('button', { name: 'Delete' }).click();
  await expect(one).toHaveCount(2);
  await earlier.getByRole('button', { name: 'Delete all earlier values' }).click();
  await expect(question.getByText('exported before still contain them')).toBeVisible();
  await question.getByRole('button', { name: 'Delete' }).click();
  await expect(earlier).toHaveCount(0);
  await expect(text()).toHaveText('fourth text');
});
