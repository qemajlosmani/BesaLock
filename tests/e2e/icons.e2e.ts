import { expect, test } from '@playwright/test';
import { press, values } from './extension.ts';
import { startIcons } from './icons.ts';
import { PASSPHRASE } from './server.ts';

const PORT = 18821;
type Icons = Awaited<ReturnType<typeof startIcons>>;
let { ONE, TWO, page, popup, popupUrl, frames, icons, clickIcon, noIcons, filled, aim } =
  {} as Icons;
let stop: Icons['stop'];
test.beforeAll(async () => {
  ({ ONE, TWO, page, popup, popupUrl, frames, icons, clickIcon, noIcons, filled, aim, stop } =
    await startIcons(PORT));
});
test.afterAll(() => stop());
test.beforeEach(() => page.bringToFront());

test('one login: a click fills it, and the form is not submitted', async () => {
  const info = test.info();
  await page.goto(`${ONE}/simple`);
  await icons(2);
  await page.screenshot({ path: info.outputPath('icon.png') });
  await clickIcon();
  await filled('anna', 'One-Pw-1');
  expect(await page.title()).not.toBe('submitted');
});

test('several logins: the click opens a list, Escape closes it', async () => {
  const info = test.info();
  await page.goto(`${TWO}/simple`);
  await icons(2);
  await clickIcon();
  await expect.poll(() => frames('list').length).toBe(1);
  await expect(frames('list')[0]?.locator('li') ?? page.locator('none')).toHaveCount(2);
  await page.waitForTimeout(800);
  await page.screenshot({ path: info.outputPath('list.png') });
  await filled('', '');
  await page.keyboard.press('Escape');
  await expect.poll(() => frames('list').length).toBe(0);
  await expect(page.locator('#pass')).toBeFocused();
  await clickIcon(0);
  await expect.poll(() => frames('list').length).toBe(1);
  await page.waitForTimeout(800);
  await frames('list')[0]
    ?.getByRole('button', { name: /anna@home/ })
    .click();
  await filled('anna@home', 'Two-Pw-2');
  await expect.poll(() => frames('list').length).toBe(0);
});

test('works with the keyboard: Tab leads from the field to its icon', async () => {
  await page.goto(`${ONE}/simple`);
  await icons(2);
  await page.locator('#pass').focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await filled('anna', 'One-Pw-1');
});

test('two steps, forms that come later, dialogs and frameworks', async () => {
  await page.goto(`${ONE}/two-step`);
  await icons(1);
  await clickIcon();
  await expect.poll(() => values(page)).toEqual({ user: 'anna' });
  await page.locator('#next').click();
  await expect(page.locator('#pass')).toBeVisible();
  await icons(1);
  await clickIcon();
  await expect.poll(() => values(page)).toEqual({ pass: 'One-Pw-1' });

  await page.goto(`${ONE}/later`);
  await page.waitForTimeout(800);
  await page.locator('#open').click();
  await icons(2);
  await clickIcon();
  await filled('anna', 'One-Pw-1');

  await page.goto(`${ONE}/controlled`);
  await icons(2);
  await clickIcon();
  await page.waitForTimeout(300);
  await filled('anna', 'One-Pw-1');
});

test('a password shown as text keeps its icon, next to the button of the page', async () => {
  await page.goto(`${ONE}/toggle`);
  await icons(2);
  const eye = await page.locator('#eye').boundingBox();
  expect((await aim()).x).toBeLessThan(eye?.x ?? 0);
  await page.locator('#eye').click();
  await expect(page.locator('#pass')).toHaveAttribute('type', 'text');
  await icons(2);
  await clickIcon();
  await filled('anna', 'One-Pw-1');
});

test('follows the field when it moves, grows or scrolls away', async () => {
  const info = test.info();
  await page.goto(`${ONE}/dark`);
  await icons(2);
  await page.screenshot({ path: info.outputPath('dark.png') });
  await page.evaluate(() => {
    document.body.style.cssText = 'padding: 150px 0 3000px 200px; zoom: 1.5';
  });
  await page.waitForTimeout(700);
  const field = await page.locator('#pass').boundingBox();
  const { x, y } = await aim();
  if (field === null) throw new Error('no field');
  expect(x).toBeGreaterThan(field.x);
  expect(x).toBeLessThan(field.x + field.width);
  expect(Math.abs(y - field.y - field.height / 2)).toBeLessThan(3);
  await clickIcon();
  await filled('anna', 'One-Pw-1');
});

test('no icon for new passwords and newsletters', async () => {
  await page.goto(`${ONE}/register`);
  await noIcons();
});

test('off for one website, and on again', async () => {
  const here = async () => {
    await page.bringToFront();
    await popup.goto(popupUrl);
    await press(popup, /^Settings$/);
    await popup.getByLabel(`Also on localhost:${PORT}`).evaluate((box: HTMLElement) => {
      box.click();
    });
  };
  await page.goto(`${ONE}/simple`);
  await icons(2);
  await here();
  await expect.poll(() => frames('icon').length).toBe(0);
  await page.goto(`${TWO}/simple`);
  await icons(2);
  await page.goto(`${ONE}/simple`);
  await noIcons();
  await here();
  await icons(2);
});

test('locked: a grey icon on login fields, which wakes up without a reload', async () => {
  const info = test.info();
  await page.goto(`${ONE}/simple`);
  await icons(2);
  await popup.goto(popupUrl);
  await press(popup, /^Lock$/);
  const names = () =>
    Promise.all(
      frames('icon').map((frame) => frame.locator('button').getAttribute('aria-label')),
    ).catch(() => []);
  const locked = 'BesaLock is locked. Unlock';
  await expect.poll(names).toEqual([locked, locked]);
  await page.waitForTimeout(900);
  await page.screenshot({ path: info.outputPath('locked.png') });
  await clickIcon();
  await page.waitForTimeout(500);
  await filled('', '');
  // While locked, every host looks the same.
  await page.goto(`http://127.0.0.1:${PORT}/simple`);
  await icons(2);
  await page.goto(`${ONE}/simple`);
  await icons(2);

  await popup.goto(popupUrl);
  await popup.locator('#bl-passphrase').fill(PASSPHRASE);
  await popup.keyboard.press('Enter');
  const fill = 'Fill in login with BesaLock';
  await expect.poll(names).toEqual([fill, fill]);
  await page.bringToFront();
  await icons(2);
  await clickIcon();
  await filled('anna', 'One-Pw-1');
});

test("a second step that slides in, like Google's: only the password is filled", async () => {
  const info = test.info();
  await page.goto(`${ONE}/slide`);
  await icons(1);
  await clickIcon();
  await expect(page.locator('#user')).toHaveValue('anna');
  await page.locator('#next').click();
  await expect(page.locator('#pass')).toBeVisible();
  await icons(1);
  const field = await page.locator('#pass').boundingBox();
  const { x, y } = await aim();
  expect(x).toBeGreaterThan((field?.x ?? 0) + 380);
  expect(Math.abs(y - (field?.y ?? 0) - 28)).toBeLessThan(3);
  await page.screenshot({ path: info.outputPath('slide.png') });
  await clickIcon();
  await expect(page.locator('#pass')).toHaveValue('One-Pw-1');
  await expect(page.locator('#hiddenEmail')).toHaveValue('anna');
  await page.locator('#pass').fill('');
  await page.locator('#show').check();
  await icons(1);
  await clickIcon();
  await expect(page.locator('#pass')).toHaveValue('One-Pw-1');
});

test('several logins: the account on the page comes first, the other one stays', async () => {
  for (const account of ['anna@home', 'anna@work']) {
    await page.goto(`${TWO}/slide`);
    await page.locator('#user').fill(account);
    await page.locator('#next').click();
    await expect(page.locator('#pass')).toBeVisible();
    await icons(1);
    await clickIcon();
    await expect.poll(() => frames('list').length).toBe(1);
    const [list] = frames('list');
    if (list === undefined) throw new Error('no list');
    await expect(list.locator('li')).toHaveCount(2);
    await expect(list.locator('li').first()).toContainText(account);
  }
});

test('A36: a login of another address of the site is offered, and filled only after adding it', async () => {
  const info = test.info();
  // Made-up pages under real names. Nothing reaches these websites.
  const [form, hosts] = [
    '<!doctype html><form><input id="user"><input id="pass" type="password"></form>',
    ['accounts.google.com', 'google.com.evil.example', 'accounts-google.com'],
  ];
  for (const host of hosts)
    await page.route(`https://${host}/**`, (route) =>
      route.fulfill({ contentType: 'text/html', body: form }),
    );
  const open = async (host: string) => {
    await page.bringToFront();
    await page.goto(`https://${host}/login`);
    await noIcons();
    await popup.goto(popupUrl);
    await expect(popup.getByText('No login saved for this website.')).toBeVisible();
  };
  const offer = popup.getByRole('button', { name: 'Use it here too' });
  for (const host of hosts.slice(1)) {
    await open(host);
    await expect(offer).toHaveCount(0);
  }
  await open('accounts.google.com');
  await press(popup, /^Use it here too$/);
  await expect(popup.locator('dd')).toHaveText(['www.google.com', 'accounts.google.com']);
  await popup.setViewportSize({ width: 384, height: 576 });
  await popup.screenshot({ path: info.outputPath('address.png') });
  // Leaving the question changes nothing.
  await press(popup, /^Cancel$/);
  await noIcons();
  await press(popup, /^Use it here too$/);
  await press(popup, /^Add address$/);
  await expect(popup.getByRole('button', { name: /^Fill/ })).toBeVisible();
  await filled('', '');
  await page.bringToFront();
  await icons(2);
  await clickIcon();
  await filled('anna@gmail.example', 'Site-Pw-1');
  await page.unrouteAll();
});

// Last, because the other tests need the icons.
test('switched off everywhere: the icons go away at once', async () => {
  await page.goto(`${ONE}/simple`);
  await icons(2);
  await popup.goto(popupUrl);
  await press(popup, /^Settings$/);
  await popup.getByLabel('Show the icon').evaluate((box: HTMLElement) => {
    box.click();
  });
  await expect.poll(() => frames('icon').length).toBe(0);
  await page.reload();
  await noIcons();
});
