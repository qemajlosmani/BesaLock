import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import {
  foundInWebApp,
  press as pressIn,
  setUpExtension,
  startBrowser,
  startSite,
  values,
} from './extension.ts';
import { PASSPHRASE, startServer } from './server.ts';
import { choose, saveKit } from './web.ts';

const SITE = 18803;
const LOGIN = `<form><input id="user" type="text" autocomplete="username">
  <input id="hidden" type="password" style="opacity:0"><input id="pass" type="password"></form>`;
const pages: Record<string, string> = {
  '/login': LOGIN,
  // A25: the same form inside a frame of another host, and nothing in the page itself.
  '/framed': `<iframe id="other" src="http://127.0.0.1:${SITE}/login"></iframe>`,
};

let server: Awaited<ReturnType<typeof startServer>>;
let site: ReturnType<typeof startSite>;
let edge: Awaited<ReturnType<typeof startBrowser>>;
let browser: BrowserContext;
let popupUrl: string;
let popup: Page;

test.beforeAll(async () => {
  server = await startServer(18802);
  site = startSite(pages, SITE);
  edge = await startBrowser();
  ({ browser, popupUrl } = edge);
});
test.afterAll(async () => {
  await edge.stop();
  site.stop();
  await server.stop();
});

/** The popup asks for the front tab when it opens, so the website has to be in front. */
async function popupOver(website: Page): Promise<Page> {
  // The popup closes itself after filling.
  if (popup.isClosed()) popup = await browser.newPage();
  await website.bringToFront();
  await popup.goto(popupUrl);
  return popup;
}
const press = (name: RegExp) => pressIn(popup, name);

test('sets up, saves a typed login, fills it, and only where it belongs', async () => {
  // An account, made in the web app.
  const web = await browser.newPage();
  const setupCode = await foundInWebApp(web, server);
  await saveKit(web);
  await web.getByRole('button', { name: 'New group in Private' }).click();
  await web.getByLabel('Name of the group').fill('Social sites');
  await web.keyboard.press('Enter');
  await expect(web.getByRole('heading', { name: 'Social sites' })).toBeVisible();

  popup = await browser.newPage();
  await setUpExtension(popup, popupUrl, setupCode);

  // Type a login on a page and save it.
  const website = await browser.newPage();
  await website.goto(`http://localhost:${SITE}/login`);
  await website.locator('#user').fill('anna');
  await website.locator('#pass').fill('Typed-Pw-1');
  await popupOver(website);
  await press(/Save login for this website/);
  await expect(popup.getByLabel('Username', { exact: true })).toHaveValue('anna');
  // The dropdown stays inside the small window.
  await popup.setViewportSize({ width: 380, height: 600 });
  await popup.getByRole('combobox', { name: 'Group' }).click();
  await expect(popup.getByRole('option')).toHaveCount(2);
  for (const option of await popup.getByRole('option').all())
    await expect(option).toBeInViewport({ ratio: 1 });
  await expect(popup.locator('body')).toHaveCSS('font-family', /^"?Inter"?/);
  const fonts = await popup.evaluate(() =>
    [...document.fonts].filter((font) => font.status === 'loaded').map((font) => font.family),
  );
  expect(fonts.join()).toContain('Inter');
  await popup.screenshot({ path: test.info().outputPath('popup-form.png') });
  await popup.keyboard.press('Escape');
  await expect(popup.getByLabel('Username', { exact: true })).toHaveValue('anna');
  await choose(popup, 'Group', 'Social sites');
  await press(/^Save$/);
  await press(/^localhost:.*anna/);
  await expect(popup.getByText('Private / Social sites', { exact: true })).toBeVisible();
  await press(/^Back$/);

  // Locked, it says what is opened.
  await press(/^Lock$/);
  await expect(popup.getByText('Muster GmbH')).toBeVisible();
  await popup.screenshot({ path: test.info().outputPath('popup-locked.png') });
  await popup.locator('#bl-passphrase').fill('wrong');
  await press(/^Unlock$/);
  await expect(popup.getByRole('alert')).toHaveCount(1);
  await popup.locator('#bl-passphrase').fill(PASSPHRASE);
  await press(/^Unlock$/);

  // Fill it on a fresh page. The invisible field stays empty.
  await website.reload();
  await expect(popup.getByRole('button', { name: /^Fill/ })).toBeVisible();
  await press(/^Fill/);
  await expect
    .poll(() => values(website))
    .toEqual({ user: 'anna', hidden: '', pass: 'Typed-Pw-1' });

  // A24: another host, although it is the same server.
  await website.goto(`http://127.0.0.1:${SITE}/login`);
  await popupOver(website);
  await expect(popup.getByText('No login saved for this website.')).toBeVisible();

  // A24: the page changes its host after the popup has opened.
  await website.goto(`http://localhost:${SITE}/login`);
  await popupOver(website);
  await expect(popup.getByRole('button', { name: /^Fill/ })).toBeVisible();
  await website.goto(`http://127.0.0.1:${SITE}/login`);
  await press(/^Fill/);
  await expect(popup.getByRole('alert')).toBeVisible();
  expect(await values(website)).toEqual({ user: '', hidden: '', pass: '' });

  // A25: a login form in a frame of another host.
  await website.goto(`http://localhost:${SITE}/framed`);
  await popupOver(website);
  await press(/^Fill/);
  await expect(popup.getByRole('alert')).toContainText('No login form');
  const frame = website.frames().find((f) => f.url().includes('127.0.0.1'));
  expect(await frame?.locator('#pass').inputValue()).toBe('');

  // A26: a page can neither frame the popup nor talk to the extension.
  await website.goto(`http://localhost:${SITE}/login`);
  const reached = await website.evaluate(async (url) => {
    const element = document.body.appendChild(document.createElement('iframe'));
    element.src = url;
    await new Promise((done) => setTimeout(done, 500));
    const runtime = (globalThis as { chrome?: { runtime?: { sendMessage?: unknown } } }).chrome
      ?.runtime?.sendMessage;
    return runtime !== undefined;
  }, popupUrl);
  expect(reached).toBe(false);
  const framed = website.frames().find((f) => f !== website.mainFrame());
  expect(await framed?.locator('bl-root').count()).toBe(0);

  // Locking empties the popup, and the key is gone from the session.
  await popupOver(website);
  await press(/^Lock$/);
  await expect(popup.locator('#bl-passphrase')).toBeVisible();
  const [worker] = browser.serviceWorkers();
  const stored = await worker?.evaluate(async () => [
    await chrome.storage.session.get(null),
    JSON.stringify(await chrome.storage.local.get(null)),
  ]);
  expect(stored?.[0]).toEqual({});
  expect(stored?.[1]).not.toContain('Typed-Pw-1');
});
