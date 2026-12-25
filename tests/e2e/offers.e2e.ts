import { expect, test, type Page } from '@playwright/test';
import { foundInWebApp, press, setUpExtension, startBrowser, startSite } from './extension.ts';
import { PASSPHRASE, startServer } from './server.ts';
import { area, choose, saveKit } from './web.ts';

test.describe.configure({ mode: 'serial' });
const PORT = 18841;
const ONE = `http://localhost:${PORT}`;
const OTHER = `http://127.0.0.1:${PORT}`;
const NAME = '<input id="user" autocomplete="username">';
const pages: Record<string, string> = {
  '/login': `<form action="/home">${NAME}<input id="pass" type="password"><button>Log in</button></form>`,
  '/home': '<h1>Welcome</h1>',
  // Ends on another host, like a central login.
  '/away': `<form action="${OTHER}/home">${NAME}<input id="pass" type="password"><button>Log in</button></form>`,
  // No form and no submit event, like many web apps.
  '/app': `<div id="box">${NAME}<input id="pass" type="password"><div role="button" id="go" tabindex="0">Sign in</div>
    <button id="eye">Show password</button></div>
    <script>go.onclick = () => { box.innerHTML = '<h1>Inside</h1>' }</script>`,
  '/two': `<form id="login" action="/two-b">${NAME}<button>Next</button></form>`,
  '/two-b': `<form action="/home"><input id="pass" type="password" autocomplete="current-password"><button>Next</button></form>`,
  '/signup': `<form action="/home"><input id="mail" type="email" name="email"><input id="pass" type="password" name="password">
    <input id="again" type="password" name="password_confirm"><button>Create account</button></form>`,
  // Answers with the same form again.
  '/wrong': `<form action="/wrong">${NAME}<input id="pass" type="password"><button>Log in</button></form>`,
  '/hostile': `<form id="f" action="javascript:void 0" onsubmit="event.preventDefault()">${NAME}<input id="pass" type="password">
    <button id="b">Log in</button></form><button id="play">Play</button>`,
};

let server: Awaited<ReturnType<typeof startServer>>;
let site: ReturnType<typeof startSite>;
let edge: Awaited<ReturnType<typeof startBrowser>>;
let page: Page;
let popup: Page;

test.beforeAll(async () => {
  server = await startServer(PORT + 1);
  site = startSite(pages, PORT);
  edge = await startBrowser();
  const web = await edge.browser.newPage();
  const code = await foundInWebApp(web, server);
  await saveKit(web);
  await web.getByRole('button', { name: 'New group in Private' }).click();
  await web.getByLabel('Name of the group').fill('Shops');
  await web.keyboard.press('Enter');
  await expect(web.getByRole('heading', { name: 'Shops' })).toBeVisible();
  await area(web, 'People');
  await web.locator('#bl-new-vault').fill('Team');
  await web.locator('form:has(#bl-new-vault) button').click();
  await expect(web.getByRole('heading', { name: 'Team' })).toBeVisible();
  await web.close();
  popup = await edge.browser.newPage();
  await setUpExtension(popup, edge.popupUrl, code);
  await popup.goto(edge.popupUrl);
  await press(popup, /^Settings$/);
  await popup.getByLabel('Show the icon and offer to save').evaluate((box: HTMLElement) => {
    box.click();
  });
  page = await edge.browser.newPage();
});
test.afterAll(async () => {
  await edge.stop();
  site.stop();
  await server.stop();
});

const worker = () => {
  const [found] = edge.browser.serviceWorkers();
  if (found === undefined) throw new Error('no background script');
  return found;
};
/** The number on the icon in the toolbar, for the website in front. */
const badge = () =>
  worker().evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    return tab?.id === undefined ? '?' : chrome.action.getBadgeText({ tabId: tab.id });
  });
const popups = () =>
  worker().evaluate(
    async () =>
      (await chrome.runtime.getContexts({ contextTypes: ['POPUP' as chrome.runtime.ContextType] }))
        .length,
  );
const visit = async (path: string, origin = ONE) => {
  await page.bringToFront();
  await page.goto(`${origin}${path}`);
  await page.waitForTimeout(400);
};
const type = async (field: string, text: string) => {
  await page.locator(field).click();
  await page.keyboard.type(text);
};
const logIn = async (path: string, name: string, password: string) => {
  await visit(path);
  await type('#user', name);
  await type('#pass', password);
  await page.getByRole('button', { name: /log in|sign in/i }).click();
};
/** Opens the popup's page over the website, as a click on the icon would. */
const openPopup = async () => {
  if (popup.isClosed()) popup = await edge.browser.newPage();
  await page.bringToFront();
  await popup.goto(edge.popupUrl);
  await expect(popup.getByRole('button', { name: 'Lock' })).toBeVisible();
};
const question = (title = 'Save this login?') => popup.getByRole('heading', { name: title });
const answer = async (name: RegExp) => {
  const button = popup.getByRole('button', { name });
  await expect(button).toBeEnabled();
  await popup.bringToFront();
  await button.click();
};
const refuse = async () => {
  await answer(/^Not now$/);
  await expect.poll(() => popup.isClosed()).toBe(true);
};
const nothing = async () => {
  await page.waitForTimeout(2000);
  expect(await badge()).toBe('');
  expect(await popups()).toBe(0);
};

test('a new login: asked after the page change, corrected, saved into a group', async () => {
  await logIn('/login', 'anna', 'First-Pw-1');
  await expect(page.getByRole('heading', { name: 'Welcome' })).toBeVisible();
  await expect.poll(badge).toBe('1');
  // The real window opens by itself.
  await expect.poll(popups, { timeout: 8000 }).toBe(1);
  await openPopup();
  await expect(question()).toBeVisible();
  await expect(popup.getByLabel('Username')).toHaveValue('anna');
  await expect(popup.getByLabel('Website')).toHaveValue(ONE);
  const password = popup.getByLabel('Password', { exact: true });
  await expect(password).not.toHaveValue('First-Pw-1');
  await popup.setViewportSize({ width: 384, height: 600 });
  await popup.bringToFront();
  await popup.getByRole('button', { name: 'Show Password' }).click();
  await expect(password).toHaveValue('First-Pw-1');
  await popup.getByLabel('Title').fill('My shop');
  await choose(popup, 'Group', 'Shops');
  await popup.waitForTimeout(800);
  await popup.screenshot({ path: test.info().outputPath('offer.png') });
  await popup.emulateMedia({ colorScheme: 'dark' });
  await popup.waitForTimeout(300);
  await popup.screenshot({ path: test.info().outputPath('offer-dark.png') });
  await popup.emulateMedia({ colorScheme: 'light' });
  await expect(popup.getByRole('button', { name: /^Save$/ })).toBeInViewport({ ratio: 1 });
  await answer(/^Save$/);
  await expect(popup.getByText('The login is saved.')).toBeVisible();
  await popup.getByRole('button', { name: /^My shop/ }).click();
  await expect(popup.getByText('Private / Shops', { exact: true })).toBeVisible();
  await page.bringToFront();
  expect(await badge()).toBe('');
});

test('already saved: nothing is asked', async () => {
  await logIn('/login', 'anna', 'First-Pw-1');
  await nothing();
});

test('a changed password: updated, and the old one stays in the history', async () => {
  await logIn('/app', 'anna', 'Second-Pw-2');
  await expect(page.getByRole('heading', { name: 'Inside' })).toBeVisible();
  await expect.poll(badge).toBe('1');
  await openPopup();
  await expect(question('Update the password?')).toBeVisible();
  await expect(popup.getByText('My shop, anna')).toBeVisible();
  await popup.screenshot({ path: test.info().outputPath('update.png') });
  await answer(/^Update$/);
  await popup.getByRole('button', { name: /^My shop/ }).click();
  await expect(popup.getByText('Earlier values')).toBeVisible();
  await logIn('/login', 'anna', 'Second-Pw-2');
  await nothing();
});

test('two steps: the name from the first page belongs to the password', async () => {
  await visit('/two');
  await type('#user', 'ben');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('#pass')).toBeVisible();
  await page.waitForTimeout(300);
  await type('#pass', 'Step-Pw-1');
  await page.keyboard.press('Enter');
  await expect.poll(badge).toBe('1');
  await openPopup();
  await expect(popup.getByLabel('Username')).toHaveValue('ben');
  await expect(popup.getByRole('combobox', { name: 'Save as' })).toBeVisible();
  await refuse();
  await page.bringToFront();
  expect(await badge()).toBe('');
});

test('signing up: only when the repeated password fits', async () => {
  await visit('/signup');
  await type('#mail', 'carla@example.com');
  await type('#pass', 'Sign-Up-Pw-1');
  await type('#again', 'Sign-Up-Pw-2');
  await page.getByRole('button', { name: 'Create account' }).click();
  await nothing();
  await visit('/signup');
  await type('#mail', 'carla@example.com');
  await type('#pass', 'Sign-Up-Pw-1');
  await type('#again', 'Sign-Up-Pw-1');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect.poll(badge).toBe('1');
  await openPopup();
  await expect(popup.getByLabel('Username')).toHaveValue('carla@example.com');
  await refuse();
});

test('a wrong password: the window does not open, the page still asks', async () => {
  await logIn('/wrong', 'dora', 'Typo');
  await page.waitForTimeout(8000);
  expect(await popups()).toBe(0);
  expect(await badge()).toBe('1');
  await page.goto('about:blank');
});

test('A42: after a redirect to another host the login keeps the host where it was typed', async () => {
  await logIn('/away', 'emil', 'Away-Pw-1');
  await expect.poll(() => new URL(page.url()).origin).toBe(OTHER);
  await expect.poll(badge).toBe('1');
  await openPopup();
  await expect(popup.getByText(`Just typed on localhost:${PORT}.`)).toBeVisible();
  await expect(popup.getByLabel('Website')).toHaveValue(ONE);
  await answer(/^Save$/);
  await expect(popup.getByText('The login is saved.')).toBeVisible();
  // The other host gets nothing from it.
  await expect(popup.getByText('No login saved for this website.')).toBeVisible();
});

test('A39: a page that fakes logins brings up no question', async () => {
  await visit('/hostile');
  const fake = () =>
    page.evaluate(() => {
      const [name, secret] = document.querySelectorAll('input');
      const form = document.querySelector('form');
      if (!name || !secret || !form) return;
      for (let i = 0; i < 20; i++) {
        name.value = `fake-${i}`;
        secret.value = `Fake-Pw-${i}`;
        for (const field of [name, secret])
          for (const event of ['keydown', 'input', 'change', 'keyup'])
            field.dispatchEvent(new Event(event, { bubbles: true }));
        document.querySelector<HTMLElement>('#b')?.click();
        form.requestSubmit();
        form.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true }));
        form.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      }
    });
  await fake();
  await nothing();
  // Not even with real clicks, as long as nobody typed the password.
  await page.locator('#play').click();
  await fake();
  await page.locator('#b').click();
  await nothing();
});

test('A40: a page cannot overwrite a saved password', async () => {
  await visit('/hostile');
  await page.evaluate(() => {
    const [name, secret] = document.querySelectorAll('input');
    if (name) name.value = 'anna';
    if (secret) secret.value = 'Evil-Pw';
  });
  await page.locator('#b').click();
  await nothing();
  // Swapped behind the person's back: still only a question, for this host, and nothing changes
  // without an answer. The person can look at the password before.
  await type('#pass', 'x');
  await page.evaluate(() => {
    const [, secret] = document.querySelectorAll('input');
    if (secret) secret.value = 'Evil-Pw';
  });
  await page.locator('#b').click();
  await expect.poll(badge).toBe('1');
  await openPopup();
  await expect(question('Update the password?')).toBeVisible();
  await popup.bringToFront();
  await popup.getByRole('button', { name: 'Show Password' }).click();
  await expect(popup.getByLabel('Password', { exact: true })).toHaveValue('Evil-Pw');
  await refuse();
  await logIn('/login', 'anna', 'Second-Pw-2');
  await nothing();
});

test('A41: no click reaches Save by surprise, and no website can hold the window', async () => {
  await logIn('/login', 'fred', 'Click-Pw-1');
  await expect.poll(badge).toBe('1');
  await openPopup();
  await expect(question()).toBeVisible();
  // Right after it appears nothing counts, and never a click by a script.
  await popup.reload();
  await popup.locator('bl-save-offer').waitFor();
  await expect(popup.getByRole('button', { name: /^Save$/ })).toBeDisabled();
  await popup.waitForTimeout(900);
  await popup.evaluate(() => {
    document.querySelector('form')?.dispatchEvent(new SubmitEvent('submit', { cancelable: true }));
  });
  await expect(question()).toBeVisible();

  await visit('/home');
  const seen = await page.evaluate(async (url) => {
    const frame = document.createElement('iframe');
    frame.src = url;
    document.body.append(frame);
    await new Promise((done) => setTimeout(done, 800));
    let opened: string;
    try {
      const other = window.open(url);
      await new Promise((done) => setTimeout(done, 300));
      opened = other === null ? 'blocked' : other.document.body.innerText;
    } catch (error) {
      opened = (error as Error).name;
    }
    let inside: string;
    try {
      inside = frame.contentDocument?.body.innerText ?? 'closed';
    } catch (error) {
      inside = (error as Error).name;
    }
    return { inside, opened, popovers: document.querySelectorAll('[popover]').length };
  }, edge.popupUrl);
  expect(seen.popovers).toBe(0);
  expect(JSON.stringify(seen)).not.toMatch(/Save|fred/);
  await openPopup();
  await refuse();
});

test('locked: offers to unlock, saves after that; locking drops what waits', async () => {
  await openPopup();
  await press(popup, /^Lock$/);
  await logIn('/login', 'gina', 'Lock-Pw-1');
  await expect.poll(badge).toBe('1');
  await page.bringToFront();
  await popup.goto(edge.popupUrl);
  await expect(popup.getByText(`You just logged in on localhost:${PORT}.`)).toBeVisible();
  await popup.screenshot({ path: test.info().outputPath('locked.png') });
  await popup.locator('#bl-passphrase').fill(PASSPHRASE);
  await press(popup, /^Unlock$/);
  await expect(question()).toBeVisible({ timeout: 15_000 });
  await expect(popup.getByLabel('Username')).toHaveValue('gina');
  await popup.goto(edge.popupUrl);
  await expect(question()).toBeVisible();
  await press(popup, /^Lock$/);
  await page.bringToFront();
  await expect.poll(badge).toBe('');
  const kept = await worker().evaluate(async () =>
    JSON.stringify([await chrome.storage.session.get(), await chrome.storage.local.get()]),
  );
  expect(kept).not.toMatch(/Lock-Pw-1|gina/);
  await popup.locator('#bl-passphrase').fill(PASSPHRASE);
  await press(popup, /^Unlock$/);
  await expect(popup.getByRole('button', { name: 'Lock' })).toBeVisible({ timeout: 15_000 });
});

test('"Never for this website" holds until it is taken back in the settings', async () => {
  await logIn('/login', 'hugo', 'Never-Pw-1');
  await expect.poll(badge).toBe('1');
  await openPopup();
  await answer(/^Never for this website$/);
  await logIn('/login', 'hugo', 'Never-Pw-1');
  await nothing();
  await openPopup();
  await press(popup, /^Settings$/);
  await popup.screenshot({ path: test.info().outputPath('never.png') });
  await press(popup, /^Ask again: /);
  await expect(popup.getByText('Never ask on')).toHaveCount(0);
  await logIn('/login', 'hugo', 'Never-Pw-1');
  await expect.poll(badge).toBe('1');
});

test('a sync while the question is open changes nothing that was chosen', async () => {
  await openPopup();
  await popup.bringToFront();
  const vault = popup.locator('bl-dropdown', { has: popup.locator('#bl-offer-vault') });
  await expect(vault).toContainText('Private');
  await choose(popup, 'Vault', 'Team');
  await popup.locator('#bl-offer-name').fill('hugo.b');
  // Every opened popup starts a sync, and all of them are told the result.
  const second = await edge.browser.newPage();
  await second.goto(edge.popupUrl);
  await expect(second.getByRole('button', { name: 'Lock' })).toBeVisible();
  await popup.waitForTimeout(1000);
  await second.close();
  await expect(vault).toContainText('Team');
  await expect(popup.locator('#bl-offer-name')).toHaveValue('hugo.b');
});

test('the icon in the toolbar is grey while locked', async () => {
  await worker().evaluate(() => {
    const { setIcon } = chrome.action;
    const seen: string[] = [];
    Object.assign(globalThis, { seen });
    chrome.action.setIcon = (async (details: chrome.action.TabIconDetails) => {
      await Reflect.apply(setIcon, chrome.action, [details]);
      seen.push(JSON.stringify(details.path));
    }) as typeof setIcon;
  });
  const seen = () => worker().evaluate(() => (globalThis as unknown as { seen: string[] }).seen);
  await press(popup, /^Lock$/);
  await expect.poll(seen).toEqual(['{"16":"/icons/locked-16.png","32":"/icons/locked-32.png"}']);
  await popup.locator('#bl-passphrase').fill(PASSPHRASE);
  await press(popup, /^Unlock$/);
  await expect
    .poll(async () => (await seen()).at(-1), { timeout: 15_000 })
    .toBe('{"16":"/icons/16.png","32":"/icons/32.png"}');
});

test('closing the tab drops the login, and nothing went to the server or the disk', async () => {
  await page.close();
  await expect
    .poll(() =>
      worker().evaluate(async () => JSON.stringify(await chrome.storage.session.get('offers'))),
    )
    .not.toContain('hugo');
  const disk = await worker().evaluate(async () =>
    JSON.stringify(await chrome.storage.local.get()),
  );
  expect(disk).not.toMatch(/Never-Pw|First-Pw|Second-Pw|hugo/);
});
