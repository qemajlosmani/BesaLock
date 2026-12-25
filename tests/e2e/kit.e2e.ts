import { expect, test, type Page } from '@playwright/test';
import { PASSPHRASE, startServer } from './server.ts';
import { area, found, saveKit, watch } from './web.ts';

let server: Awaited<ReturnType<typeof startServer>>;
test.beforeAll(async () => {
  server = await startServer(18875);
});
test.afterAll(() => server.stop());

const value = (page: Page, label: string) =>
  page.locator(`dt:text-is("${label}") + dd`).innerText();
async function openKitPage(page: Page): Promise<void> {
  await area(page, 'Settings');
  await page.getByRole('link', { name: 'Recovery kit', exact: true }).click();
}
async function makeKit(page: Page): Promise<string> {
  await page.locator('#bl-kit-passphrase').fill(PASSPHRASE);
  await page.getByRole('button', { name: 'Make a new recovery kit' }).click();
  await expect(page.getByRole('heading', { name: 'Save your recovery kit' })).toBeVisible();
  return value(page, 'Recovery key');
}
async function recover(page: Page, recoveryKey: string): Promise<void> {
  await page.locator('[name=recoveryKey]').fill(recoveryKey);
  await page.keyboard.press('Enter');
  for (const field of ['#bl-new-passphrase', '#bl-repeat-passphrase'])
    await page.locator(field).fill('harbour-Copper-58-lantern-oak');
  await page.keyboard.press('Enter');
}

test('a new kit, then out, then in again with it, and the old one is refused', async ({
  browser,
}) => {
  const errors: string[] = [];
  const page = watch(await (await browser.newContext()).newPage(), errors);
  await page.goto(server.origin);
  await found(page, server.code);
  const first = await value(page, 'Recovery key');
  await saveKit(page);
  await openKitPage(page);
  await expect(page.getByText(/^Confirmed on/)).toBeVisible();
  await expect(page.getByText('It is also in the old kit')).toBeVisible();
  await expect(page.locator('bl-kit-notice')).toBeEmpty();

  // A wrong passphrase shows nothing.
  await page.locator('#bl-kit-passphrase').fill('wrong');
  await page.getByRole('button', { name: 'Make a new recovery kit' }).click();
  await expect(page.getByRole('alert')).toBeVisible();

  // Cancelled: nothing has changed.
  const dropped = await makeKit(page);
  await expect(page.getByText('This kit does not count yet')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel, keep my old kit' }).click();
  await expect(page.getByText('Your old kit is still valid')).toBeVisible();

  const recoveryKey = await makeKit(page);
  expect(recoveryKey).not.toBe(dropped);
  const setupCode = await value(page, 'Setup code');
  await page.locator('#bl-kit-check').fill('0000');
  await page.getByRole('button', { name: 'I have saved the kit' }).click();
  await expect(page.getByText('not the last 4 characters')).toBeVisible();
  await page.locator('#bl-kit-check').fill(recoveryKey.slice(-4));
  await page.getByRole('button', { name: 'I have saved the kit' }).click();
  await expect(page.getByText('Your new recovery kit counts now')).toBeVisible();
  await page.getByRole('link', { name: 'Devices and activity' }).click();
  await expect(page.getByText('Made a new recovery kit', { exact: true })).toHaveCount(1);

  // Out of this browser, and in again with the paper only.
  await area(page, 'Notifications');
  await expect(page.getByText('Nothing needs your attention')).toBeVisible();
  await page.getByRole('button', { name: 'Lock' }).click();
  await page.getByRole('button', { name: 'Use another account on this device' }).click();
  await page.locator('dialog[open] .btn-danger-solid').click();
  await page.getByRole('button', { name: 'Use your recovery kit' }).click();
  await page.locator('[name=setupCode]').fill(setupCode);
  for (const refused of [first, dropped]) {
    await recover(page, refused);
    await expect(page.getByRole('alert')).toBeVisible();
  }
  await recover(page, recoveryKey);
  await expect(page.getByRole('link', { name: 'All entries' }).first()).toBeVisible();
  // The refusal is meant to be there, and the browser reports it.
  expect(errors.filter((error) => !error.includes('401'))).toEqual([]);
});

test('without a confirmed kit there is a reminder, until it is closed', async ({ browser }) => {
  const own = await startServer(18876);
  try {
    const context = await browser.newContext();
    const page = watch(await context.newPage(), []);
    // The kit of the setup is on the screen, and the browser is closed by force.
    await page.goto(own.origin);
    await found(page, own.code);
    await expect(page.getByRole('heading', { name: 'Save your recovery kit' })).toBeVisible();
    const next = await context.newPage();
    await page.close({ runBeforeUnload: false });
    await next.goto(own.origin);
    await next.locator('#bl-passphrase').fill(PASSPHRASE);
    await next.getByRole('button', { name: 'Unlock', exact: true }).click();
    const reminder = next.locator('bl-kit-notice');
    await expect(reminder).toContainText('does not know whether you have a recovery kit');
    await reminder.getByRole('link').click();
    await expect(next.getByText('Nobody has confirmed that a kit was saved')).toBeVisible();
    await reminder.getByRole('button', { name: 'Dismiss' }).click();
    await expect(reminder).toBeEmpty();
    await next.reload();
    await next.locator('#bl-passphrase').fill(PASSPHRASE);
    await next.getByRole('button', { name: 'Unlock', exact: true }).click();
    await area(next, 'Settings');
    await expect(reminder).toBeEmpty();
  } finally {
    await own.stop();
  }
});
