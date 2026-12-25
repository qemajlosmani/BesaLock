import { expect, test, type Page } from '@playwright/test';
import { foundInWebApp, setUpExtension, startBrowser } from './extension.ts';
import { startServer } from './server.ts';
import { area, pick, saveKit, setUp, watch } from './web.ts';

/** The help in the web app, before unlocking, without a connection and in the extension. */
let server: Awaited<ReturnType<typeof startServer>>;
/** How many topics there are. A new one belongs here too. */
const TOPICS = 22;
let page: Page;
const errors: string[] = [];
test.beforeAll(async ({ browser }) => {
  server = await startServer(18881);
  page = await setUp(browser, server, errors);
  await page.setViewportSize({ width: 1366, height: 768 });
});
test.afterAll(() => server.stop());
const topics = (on: Page) => on.locator('bl-help nav button');
const title = (on: Page) => on.locator('#bl-help-title');
const shot = (on: Page, name: string) =>
  on.screenshot({ path: test.info().outputPath(`${name}.png`) });

/** Opens every topic and looks for anything that does not fit. */
async function readAll(on: Page): Promise<void> {
  await expect(topics(on)).toHaveCount(TOPICS);
  for (let i = 0; i < TOPICS; i++) {
    const row = topics(on).nth(i);
    const name = await row.innerText();
    await row.click();
    await expect(title(on)).toHaveText(name);
    await expect(title(on)).toBeFocused();
    await expect(title(on)).toBeInViewport();
    const wide = await on
      .locator('bl-help article')
      .evaluate((article) =>
        [article, ...article.querySelectorAll('*')]
          .filter((part) => part.scrollWidth > part.clientWidth + 1 && part.clientWidth > 0)
          .map((part) => part.outerHTML.slice(0, 80)),
      );
    expect(wide, name).toEqual([]);
    const back = on.getByRole('button', { name: /^(All topics|Alle Themen)$/ });
    if (await back.isVisible()) {
      await back.click();
      await expect(row).toBeFocused();
    }
  }
}

test('the bar leads to the help, and the search finds words in the text', async () => {
  await area(page, 'Help');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Help');
  await expect(title(page)).toHaveText('First steps');
  await expect(page.locator('bl-help article')).toContainText('No outside expert has reviewed');
  await shot(page, 'laptop');
  await page.locator('#bl-help-search').fill('keepass');
  await expect(topics(page)).toHaveCount(1);
  await topics(page).click();
  await expect(title(page)).toHaveText('Import from another program');
  await expect(page.locator('bl-help article')).toContainText('Delete the exported file');
  await shot(page, 'search');
  await page.locator('#bl-help-search').fill('zzz');
  await expect(page.getByText('Nothing about this in the help.')).toBeVisible();
  await page.locator('#bl-help-search').fill('');
});

test('every topic opens and fits, in English and German', async () => {
  await readAll(page);
  await area(page, 'Settings');
  await pick(page, 'Language', 'Deutsch');
  await page.getByRole('link', { name: 'Hilfe', exact: true }).click();
  await expect(title(page)).toHaveText('Erste Schritte');
  await readAll(page);
  await page.emulateMedia({ colorScheme: 'dark' });
  await topics(page).nth(4).click();
  await expect(title(page)).toHaveText('Tresore und Gruppen');
  // The colours of the fields change slowly.
  await page
    .locator('#bl-help-search')
    .evaluate((field) => Promise.all(field.getAnimations().map((change) => change.finished)));
  await shot(page, 'dark-german');
  await page.emulateMedia({ colorScheme: 'light' });
});

test('on a phone the list and the topic take turns, and the way back works', async () => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(server.origin);
  await page.locator('#bl-passphrase').fill('gravel-Tulip-93-anchor-mist');
  await page.locator('form button[type=submit]').click();
  await area(page, 'Hilfe');
  await expect(title(page)).toBeHidden();
  await shot(page, 'phone-list');
  await readAll(page);
  await topics(page).nth(8).click();
  await expect(title(page)).toBeFocused();
  await shot(page, 'phone-topic');
  await page.goBack();
  await expect(topics(page).first()).toBeVisible();
  await page.setViewportSize({ width: 1366, height: 768 });
});

test('the question marks lead to the matching topic', async () => {
  await area(page, 'Einstellungen');
  await pick(page, 'Sprache', 'English');
  for (const [path, name, heading] of [
    ['settings', 'Browser extension', 'Browser extension'],
    ['settings', 'Unlock with a passkey', 'Unlock with a passkey'],
    ['settings', 'Password review and leaks', 'Password review and leaks'],
    ['transfer', 'Import from another program', 'Import from another program'],
    ['devices', 'Devices and locking', 'Devices and locking'],
  ] as const) {
    await area(page, 'Settings');
    if (path === 'transfer') await page.getByRole('link', { name: 'Import and export' }).click();
    if (path === 'devices') await page.getByRole('link', { name: 'Devices and activity' }).click();
    await page.getByRole('link', { name: `Help: ${name}` }).click();
    await expect(title(page)).toHaveText(heading);
  }
  await area(page, 'People');
  await shot(page, 'marks');
  await page.getByRole('link', { name: 'Help: Invite and remove people' }).click();
  await expect(title(page)).toHaveText('Invite and remove people');
  // One topic leads to another.
  await topics(page).filter({ hasText: 'Common problems' }).click();
  await page.locator('article').getByRole('button', { name: 'The icon in login fields' }).click();
  await expect(title(page)).toHaveText('The icon in login fields');
});

test('before unlocking the help is a window, and what was typed stays', async () => {
  await page.getByRole('button', { name: 'Lock', exact: true }).click();
  await page.locator('#bl-passphrase').fill('half typed');
  await page.getByRole('button', { name: 'Help', exact: true }).click();
  await topics(page).filter({ hasText: 'Recovery kit' }).click();
  await expect(page.locator('dialog article')).toContainText('You lost the kit');
  await shot(page, 'locked');
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog.help-window')).toBeHidden();
  await expect(page.locator('#bl-passphrase')).toHaveValue('half typed');
});

test('the help opens without a connection, also when it was never open before', async ({
  browser,
}) => {
  const own = await startServer(18882);
  const context = await browser.newContext();
  const fresh = watch(await context.newPage(), []);
  // The page asks for the help by itself, as a file of its own.
  const helpArrived = fresh.waitForResponse(
    async (answer) =>
      answer.url().endsWith('.js') && (await answer.text()).includes('bl-help-page'),
  );
  await foundInWebApp(fresh, own);
  await saveKit(fresh);
  await (await helpArrived).finished();
  await own.stop();
  await area(fresh, 'Help');
  await expect(title(fresh)).toHaveText('First steps');
  await context.close();
  expect(errors).toEqual([]);
});

test('the extension has the same help, before and after connecting', async () => {
  const { browser, popupUrl, stop } = await startBrowser();
  try {
    const own = await startServer(18883);
    const web = await browser.newPage();
    const code = await foundInWebApp(web, own);
    const popup = watch(await browser.newPage(), errors);
    await popup.setViewportSize({ width: 384, height: 576 });
    await popup.goto(popupUrl);
    await popup.getByRole('button', { name: 'Help', exact: true }).click();
    await expect(topics(popup)).toHaveCount(TOPICS);
    await popup.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(popup.getByRole('button', { name: 'Add this device' })).toBeVisible();
    // Only another part after '#' would not load the page anew.
    await popup.goto('about:blank');
    await setUpExtension(popup, popupUrl, code);
    await popup.getByRole('button', { name: 'Help', exact: true }).click();
    await shot(popup, 'popup-list');
    await readAll(popup);
    await topics(popup).filter({ hasText: 'The icon in login fields' }).click();
    await expect(title(popup)).toBeFocused();
    await shot(popup, 'popup-topic');
    await own.stop();
    expect(errors).toEqual([]);
  } finally {
    await stop();
  }
});
