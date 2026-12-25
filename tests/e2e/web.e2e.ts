import { readFileSync } from 'node:fs';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { PASSPHRASE, startServer } from './server.ts';
import { area, choose, choosePassphrase, found, saveKit, setUp, vault, watch } from './web.ts';

let server: Awaited<ReturnType<typeof startServer>>;
test.beforeAll(async () => {
  server = await startServer(18801);
});
test.afterAll(() => server.stop());

const errors: string[] = [];

test('two people share a vault from the first visit on', async ({ browser }, testInfo) => {
  const anna = watch(await (await browser.newContext()).newPage(), errors);
  await anna.goto(server.origin);
  await found(anna, server.code);
  await saveKit(anna);

  await area(anna, 'People');
  await anna.locator('#bl-new-vault').fill('Office');
  await anna.locator('form:has(#bl-new-vault) button').click();
  await expect(anna.getByRole('heading', { name: 'Office' })).toBeVisible();
  await anna.locator('#bl-invite').fill('ben@example.com');
  await anna.locator('form:has(#bl-invite) button').click();
  const link = await anna.locator('#bl-link').inputValue();

  const ben = watch(await (await browser.newContext()).newPage(), errors);
  await ben.goto(link);
  await choosePassphrase(ben);
  await saveKit(ben);
  await expect(ben.getByRole('heading', { level: 1 })).toContainText('Almost there');

  await anna.reload();
  await anna.locator('#bl-passphrase').fill(PASSPHRASE);
  await anna.keyboard.press('Enter');
  await area(anna, 'People');
  await anna.getByRole('button', { name: /Confirm.*ben@example.com/ }).click();
  const office = anna.locator('bl-card', { has: anna.getByRole('heading', { name: 'Office' }) });
  await choose(office, 'Person', 'ben@example.com');
  await office.getByRole('button', { name: 'Add person' }).click();
  await expect(office.locator('li', { hasText: 'ben@example.com' })).toBeVisible();

  // Ben's page hears about it by itself.
  await expect(ben.locator('#bl-menu').getByText('Office')).toBeVisible({ timeout: 15_000 });
  await ben.locator('#bl-menu').getByText('Office').click();
  await ben.getByRole('button', { name: 'New entry' }).click();
  await ben.getByLabel('Title').fill('Hosting');
  await ben.getByLabel('Username', { exact: true }).fill('admin');
  await ben.getByRole('button', { name: 'Save' }).click();
  await expect(ben.getByRole('heading', { name: 'Hosting' })).toBeVisible();

  await area(anna, 'All entries');
  await vault(anna, 'Office');
  await expect(anna.getByRole('button', { name: /Hosting/ })).toBeVisible({ timeout: 15_000 });
  // The font comes with the app, not from the computer or another server.
  const fonts = await anna.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family);
  });
  expect(fonts.join()).toContain('Inter');
  await anna.screenshot({ path: testInfo.outputPath('entries.png') });

  // A table from another program goes in, an encrypted file comes out and can be read again.
  await area(anna, 'Settings');
  await anna.getByRole('link', { name: 'Import and export' }).click();
  const table = 'name,username,password\nBank,anna,pw-Bank-1\nShop,anna,pw-Shop-1\n';
  await anna.locator('#bl-file').setInputFiles({
    name: 'table.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(table),
  });
  await anna.getByRole('button', { name: 'Import (2)' }).click();
  await expect(anna.getByText('Entries imported: 2')).toBeVisible();
  for (const field of await anna.locator('bl-passphrase-fields input').all())
    await field.fill('velvet-Orbit-47-pepper-dune');
  const download = anna.waitForEvent('download');
  await anna.getByRole('button', { name: 'Save file' }).click();
  const file = await (await download).path();
  expect(readFileSync(file).includes('pw-Bank-1')).toBe(false);
  await anna.locator('#bl-file').setInputFiles(file);
  await anna.locator('#bl-file-passphrase').fill('velvet-Orbit-47-pepper-dune');
  await anna.keyboard.press('Enter');
  await expect(anna.getByText('Already in this vault: 2')).toBeVisible();
  await anna.screenshot({ path: testInfo.outputPath('transfer.png'), fullPage: true });

  await area(anna, 'People');
  await anna.screenshot({ path: testInfo.outputPath('people.png'), fullPage: true });
  expect(errors).toEqual([]);
});

/** Edge's own stand-in for a fingerprint reader or security key. */
async function authenticator(page: Page, hasPrf: boolean): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      ctap2Version: 'ctap2_1',
      transport: hasPrf ? 'internal' : 'usb',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
      hasPrf,
    },
  });
}

/** A new company with the settings page open. */
async function openSettings(browser: Browser, own: Awaited<ReturnType<typeof startServer>>) {
  const page = await setUp(browser, own, errors);
  await area(page, 'Settings');
  return page;
}
const addPasskey = async (page: Page, passphrase: string) => {
  const add = page.getByRole('button', { name: 'Add passkey' });
  if (!(await page.locator('#bl-passkey-passphrase').isVisible())) await add.click();
  await page.locator('#bl-passkey-passphrase').fill(passphrase);
  await add.click();
};

test('a passkey unlocks until it is removed', async ({ browser }, testInfo) => {
  const own = await startServer(18813);
  try {
    const page = await openSettings(browser, own);
    await authenticator(page, true);
    await addPasskey(page, 'wrong');
    await expect(page.getByRole('alert')).toContainText('Check what you typed');
    await addPasskey(page, PASSPHRASE);
    const remove = page.getByRole('button', { name: /Remove passkey/ });
    await expect(remove).toHaveCount(1);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('passkey.png') });

    await page.getByRole('button', { name: 'Lock' }).click();
    const unlock = page.getByRole('button', { name: 'Unlock with a passkey' });
    await expect(unlock).toBeFocused();
    await page.screenshot({ path: testInfo.outputPath('unlock.png') });
    await page.keyboard.press('Enter');
    await area(page, 'Settings');

    await remove.click();
    await page.getByRole('button', { name: 'Remove', exact: true }).last().click();
    await expect(remove).toHaveCount(0);
    await page.getByRole('button', { name: 'Lock' }).click();
    await page.locator('#bl-passphrase').fill(PASSPHRASE);
    await expect(unlock).toHaveCount(0);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  } finally {
    await own.stop();
  }
});

test('a passkey without PRF is refused with a clear message', async ({ browser }, testInfo) => {
  const own = await startServer(18814);
  try {
    const page = await openSettings(browser, own);
    await authenticator(page, false);
    await addPasskey(page, PASSPHRASE);
    await expect(page.getByRole('alert')).toContainText('PRF');
    await expect(page.getByRole('button', { name: /Remove passkey/ })).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('without-prf.png') });
  } finally {
    await own.stop();
  }
});
