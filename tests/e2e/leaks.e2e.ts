import { expect, test } from '@playwright/test';
import { foundInWebApp, press, setUpExtension, startBrowser, startSite } from './extension.ts';
import { answerLeaks } from './leaks.ts';
import { startServer } from './server.ts';
import { area, importTable, saveKit, watch } from './web.ts';

const TABLE = [
  'name,url,username,password',
  'Forum,http://localhost:18852/forum,anna,summer-2019',
  'Shop,http://localhost:18852/shop,anna,letmein',
  'Bank,http://localhost:18852/bank,anna,xK9_unknown-Zebra-77',
].join('\n');

test('agree, check, see what is compromised, and change it', async () => {
  const server = await startServer(18851);
  const site = startSite({ '/forum': '<h1>Forum</h1>' }, 18852);
  const edge = await startBrowser();
  const shot = (name: string) => test.info().outputPath(`${name}.png`);
  try {
    const service = await answerLeaks(edge.browser, { 'summer-2019': 4711, letmein: 52_373_976 });
    const errors: string[] = [];
    const web = watch(await edge.browser.newPage(), errors);
    await web.setViewportSize({ width: 1280, height: 900 });
    const code = await foundInWebApp(web, server);
    await saveKit(web);
    await importTable(web, TABLE, 3);

    await area(web, 'All entries');
    await area(web, 'Security');
    await expect(
      web.getByText('Not checked. Turn on the check for leaked passwords.'),
    ).toBeVisible();
    expect(service.asked).toEqual([]);
    await web.getByLabel('Check my passwords there').check();
    await expect(web.getByText('Last check:')).toBeVisible();
    expect(service.asked).toHaveLength(3);
    for (const { url, init } of service.asked) {
      expect(url).toMatch(/\/range\/[0-9A-F]{5}$/);
      const headers = init?.headers as Record<string, string>;
      expect(headers['referer']).toBeUndefined();
      expect(headers['cookie']).toBeUndefined();
    }
    const leaked = web.getByRole('listitem').filter({ hasText: 'Compromised' });
    await expect(leaked).toContainText('2');
    await web.screenshot({ path: shot('security'), fullPage: true });
    // From the numbers to the entries, each with its reason.
    await web.getByRole('link', { name: 'Show: Compromised' }).click();
    await expect(web.locator('bl-entry-list li')).toHaveCount(2);
    await expect(web.locator('bl-entry-list li').first()).toContainText('Compromised');
    await web
      .locator('bl-entry-list')
      .getByRole('button', { name: /^Forum/ })
      .click();

    // Opens the website and the form with the generator.
    const opened = edge.browser.waitForEvent('page');
    await web.getByRole('button', { name: 'Change password' }).click();
    await (await opened).close();
    await expect(web.getByRole('button', { name: 'Generate' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    await web.getByRole('button', { name: 'Cancel' }).click();
    await expect(web.getByText('was found 4,711 times')).toBeVisible();
    await web.screenshot({ path: shot('detail') });
    await web.emulateMedia({ colorScheme: 'dark' });
    await web.waitForTimeout(300);
    await web.screenshot({ path: shot('detail-dark') });
    await web.emulateMedia({ colorScheme: 'light' });

    // A bad new password is saved, and the warning comes right after it.
    await web.getByRole('button', { name: 'Edit' }).click();
    await web.locator('#bl-field-password').fill('letmein');
    await web.getByRole('button', { name: 'Save' }).click();
    await expect(web.getByText('was found 52,373,976 times')).toBeVisible();
    await web.getByRole('button', { name: 'Edit' }).click();
    await web.locator('#bl-field-password').fill('Another-Unknown-Pw-31');
    await web.getByRole('button', { name: 'Save' }).click();
    await expect(web.getByText(/was found/)).toHaveCount(0);
    expect(errors).toEqual([]);

    // The extension asks for itself, and only after agreeing there as well.
    const popup = await edge.browser.newPage();
    await popup.setViewportSize({ width: 384, height: 700 });
    await setUpExtension(popup, edge.popupUrl, code);
    await popup.goto(edge.popupUrl);
    await expect(popup.getByRole('button', { name: /^Shop/ })).toBeVisible();
    await expect(popup.getByText('Compromised')).toHaveCount(0);
    const before = service.asked.length;
    await press(popup, /^Settings$/);
    await popup.getByLabel('Check my passwords there').check();
    await expect(popup.getByText('Last check:')).toBeVisible();
    expect(service.asked).toHaveLength(before + 3);
    await popup.screenshot({ path: shot('popup-settings'), fullPage: true });
    await press(popup, /^Back$/);
    await expect(popup.getByText('Compromised')).toHaveCount(1);
    await popup.screenshot({ path: shot('popup-list') });
    await popup.getByRole('button', { name: /^Shop/ }).click();
    await popup.getByRole('button', { name: 'Change password' }).click();
    await expect(popup.getByText('The website is open in a new tab')).toBeVisible();
    await popup.screenshot({ path: shot('popup-change') });
  } finally {
    await edge.stop();
    site.stop();
    await server.stop();
  }
});
