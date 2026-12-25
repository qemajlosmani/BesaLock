import { expect, test, type Page } from '@playwright/test';
import { PASSPHRASE, startServer } from './server.ts';
import { area, choosePassphrase, saveKit, watch } from './web.ts';

let server: Awaited<ReturnType<typeof startServer>>;
test.beforeAll(async () => {
  server = await startServer(18817);
});
test.afterAll(() => server.stop());

/** Every view at laptop and phone width, light and dark, and nothing wider than the window. */
async function picture(page: Page, name: string): Promise<void> {
  for (const [size, width, height] of [
    ['phone', 390, 844],
    ['laptop', 1366, 768],
  ] as const)
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.screenshot({
        path: test.info().outputPath(`${name}-${size}-${colorScheme}.png`),
      });
      const tooWide = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(tooWide, `${name} ${size}`).toBeLessThanOrEqual(0);
    }
}

test('the whole way in', async ({ browser }) => {
  const errors: string[] = [];
  const page = watch(await (await browser.newContext({ locale: 'en' })).newPage(), errors);
  await page.goto(server.origin);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('What would you like to do?');
  await picture(page, 'choices');

  // The icons of the tab and the home screen are really there.
  const icons = page.locator('link[rel="icon"], link[rel="apple-touch-icon"]');
  await expect(icons).toHaveCount(3);
  for (const icon of await icons.all()) {
    const file = (await icon.getAttribute('href')) ?? '';
    const answer = await page.request.get(new URL(file, server.origin).href);
    expect(answer.headers()['content-type'], file).toMatch(/^image\/(png|svg\+xml)/);
  }

  // Step 1 asks for the company, and keeps what was typed when one comes back to it.
  await page.getByRole('button', { name: 'Set up a company' }).click();
  await expect(page.getByText('Step 1 of 3')).toBeVisible();
  await expect(page.getByLabel('Company name')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Step 1 of 3')).toBeVisible();
  await page.getByLabel('Company name').fill('Muster GmbH');
  await page.locator('[name=serverCode]').fill('WRONG-WRONG-WRONG-WRONG');
  await picture(page, 'create');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Step 2 of 3')).toBeVisible();
  await expect(page.locator('[name=email]')).toBeFocused();
  await page.locator('[name=email]').fill('anna@example.com');
  await picture(page, 'create-access');
  await choosePassphrase(page);

  // The server refused the code from step 1, so that is where the person lands.
  await expect(page.getByRole('alert')).toContainText('server setup code is wrong');
  await expect(page.getByText('Step 1 of 3')).toBeVisible();
  await expect(page.getByLabel('Company name')).toHaveValue('Muster GmbH');
  await picture(page, 'create-refused');
  await page.locator('[name=serverCode]').fill(server.code);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();

  // The kit cannot be skipped: neither by the button nor by closing the page.
  await expect(page.getByText('Step 3 of 3')).toBeVisible();
  await picture(page, 'kit');
  const setupCode = await page.locator('dt:text("Setup code") + dd').innerText();
  const recoveryKey = await page.locator('dt:text("Recovery key") + dd').innerText();
  await page.locator('#bl-kit-check').fill('0000');
  await page.locator('form button[type=submit]').click();
  await expect(page.getByRole('alert')).toBeVisible();
  const asked = page.waitForEvent('dialog');
  void page.close({ runBeforeUnload: true });
  const question = await asked;
  expect(question.type()).toBe('beforeunload');
  await question.dismiss();
  await saveKit(page);
  await expect(page.locator('bl-sidebar header')).toContainText('Muster GmbH');

  // Locked: what is opened, one main action, and messages that move nothing.
  await page.getByRole('button', { name: 'Lock' }).click();
  await expect(page.getByRole('navigation', { name: 'Areas' })).toBeHidden();
  await expect(page.getByText('Muster GmbH')).toBeVisible();
  await expect(page.getByText('anna@example.com')).toBeVisible();
  const field = page.locator('#bl-passphrase');
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute('autocomplete', 'current-password');
  await expect(page.locator('input[autocomplete=username]')).toHaveValue('anna@example.com');
  await picture(page, 'locked');
  const button = page.getByRole('button', { name: 'Unlock', exact: true });
  const before = await button.boundingBox();
  await field.fill('not the passphrase');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Unlocking…' })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('did not work');
  expect(await button.boundingBox()).toEqual(before);
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('');
  await picture(page, 'locked-wrong');
  // A stand-in for the key, which automated browsers do not have.
  await field.dispatchEvent('keydown', { key: 'CapsLock', modifierCapsLock: true });
  await expect(page.getByText('Caps Lock is on.')).toBeVisible();

  // Another person: an invitation, then waiting.
  await field.fill(PASSPHRASE);
  await page.keyboard.press('Enter');
  await area(page, 'People');
  await page.getByLabel('Company name').fill('Muster Holding');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('The new name is saved.')).toBeVisible();
  await page.locator('#bl-invite').fill('ben@example.com');
  await page.locator('form:has(#bl-invite) button').click();
  const link = await page.locator('#bl-link').inputValue();
  const ben = watch(await (await browser.newContext({ locale: 'en' })).newPage(), errors);
  await ben.goto(link);
  await expect(ben.getByText('Step 1 of 2')).toBeVisible();
  await expect(ben.getByText(`This invitation is for localhost:18817.`)).toBeVisible();
  await picture(ben, 'join');
  await choosePassphrase(ben);
  await saveKit(ben);
  await expect(ben.getByRole('heading', { level: 1 })).toHaveText('Almost there');
  await picture(ben, 'waiting');

  // Another device, and the way back in with the kit. In German.
  const other = watch(await (await browser.newContext({ locale: 'de' })).newPage(), errors);
  await other.goto(server.origin);
  await picture(other, 'german-choices');
  await other.getByRole('button', { name: 'Dieses Gerät' }).click();
  await picture(other, 'german-device');
  await other.locator('[name=setupCode]').fill(setupCode);
  await other.locator('#bl-passphrase').fill(PASSPHRASE);
  await other.keyboard.press('Enter');
  await expect(other.locator('bl-sidebar header')).toContainText('Muster Holding');
  await other.getByRole('button', { name: 'Sperren' }).click();
  await other.getByRole('button', { name: 'anderes Konto' }).click();
  await other.locator('bl-confirm').getByRole('button').last().click();
  await other.getByRole('button', { name: 'Notfallblatt' }).click();
  await expect(other.getByText('Schritt 1 von 2')).toBeVisible();
  await other.locator('[name=setupCode]').fill(setupCode);
  await other.locator('[name=recoveryKey]').fill(recoveryKey);
  await picture(other, 'german-recover');
  await other.keyboard.press('Enter');
  await other.locator('#bl-new-passphrase').fill(PASSPHRASE);
  await other.locator('#bl-repeat-passphrase').fill(PASSPHRASE);
  await picture(other, 'german-recover-passphrase');
  await other.keyboard.press('Enter');
  await expect(other.locator('bl-sidebar header')).toContainText('Muster Holding');
  expect(errors.filter((text) => !/status of 4\d\d/.test(text))).toEqual([]);
});
