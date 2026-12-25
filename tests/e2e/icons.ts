import { expect, type Page } from '@playwright/test';
import {
  foundInWebApp,
  press,
  setUpExtension,
  startBrowser,
  startSite,
  values,
} from './extension.ts';
import { startServer } from './server.ts';
import { area } from './web.ts';

/** One login is saved for the first host, two for the second. The next port is for the server. */
export async function startIcons(port: number) {
  const ONE = `http://localhost:${port}`;
  const TWO = `http://localhost:${port + 1}`;
  const FORM = `<form onsubmit="event.preventDefault(); document.title = 'submitted'">
  <input id="user" name="user"> <input id="pass" type="password"> <button>Go</button></form>`;
  const pages: Record<string, string> = {
    '/simple': FORM,
    '/two-step': `<form id="login"><input id="user" name="username" autocomplete="username"></form>
    <button id="next" onclick="document.querySelector('form').innerHTML =
      '<input id=pass type=password autocomplete=current-password>'">Next</button>`,
    '/later': `<button id="open" onclick="document.querySelector('dialog').showModal()">Log in</button>
    <dialog></dialog><script>setTimeout(() => {
      document.querySelector('dialog').innerHTML = '<input id=user><input id=pass type=password>';
    }, 700)</script>`,
    // Like React: the field remembers what the program wrote, and undoes changes without an event.
    '/controlled': `${FORM}<script>
    for (const input of document.querySelectorAll('input')) {
      const own = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
      let state = '', seen = '';
      Object.defineProperty(input, 'value', { configurable: true,
        get() { return own.get.call(this) }, set(v) { seen = v; own.set.call(this, v) } });
      document.addEventListener('input', (e) => {
        if (e.target === input && own.get.call(input) !== seen) state = seen = own.get.call(input);
      });
      setInterval(() => { if (own.get.call(input) !== state) own.set.call(input, state) }, 50);
    }</script>`,
    '/toggle': `<style>form { position: relative; width: 320px } input { width: 300px; height: 40px }
      #eye { position: absolute; right: 30px; top: 60px }</style>
    <form><input id="user"><br><input id="pass" type="password">
    <button id="eye" type="button" onclick="pass.type = pass.type === 'text' ? 'password' : 'text'">x</button></form>`,
    '/register': `<form><input id="user"><input id="pass" type="password" autocomplete="new-password">
    <input id="again" type="password" autocomplete="new-password"></form>
    <form><input id="mail" type="email"><button>Newsletter</button></form>`,
    '/framed': `<h1>Shop</h1><iframe width="600" height="200" src="http://localhost:${port}/simple"></iframe>`,
    '/foreign': `<h1>Shop</h1><iframe width="600" height="200" src="http://127.0.0.1:${port}/simple"></iframe>`,
    // Built like Google's sign-in: no form, hidden extra fields, and a second step that slides in
    // without a new address. The account is shown as text and kept in a hidden field.
    '/slide': `<style>:root { color-scheme: dark } #steps { width: 460px; overflow: hidden; margin: 60px }
        .step { position: relative; transition: transform .35s, opacity .35s } .field { position: relative; width: 460px; height: 56px }
        .field input[type=password], .field input[type=text] { width: 100%; height: 100%; box-sizing: border-box; border: 0; padding: 13px 15px }
        .line, .label { position: absolute; inset: 0; pointer-events: none; border: 1px solid #888; z-index: 1 }
        .label { border: 0; padding: 16px }</style>
      <div id="steps"><div class="step"><div class="field"><input id="user" type="text" name="identifier"
        autocomplete="username webauthn"><div class="line"></div></div>
        <input type="password" name="hiddenPassword" tabindex="-1" aria-hidden="true" style="display:none"></div></div>
      <button id="next">Next</button><script>document.querySelector('#next').onclick = () => {
        const account = document.querySelector('#user').value;
        const step = document.createElement('div');
        step.className = 'step';
        step.style.cssText = 'transform: translateX(100%); opacity: 0';
        step.innerHTML = '<div id="account"></div><input id="hiddenEmail" type="email" name="identifier" tabindex="-1" aria-hidden="true" style="position:absolute;width:1px;height:1px">' +
          '<div class="field"><input id="pass" type="password" name="Passwd" autocomplete="current-password"><div class="label">Enter your password</div><div class="line"></div></div>' +
          '<label><input id="show" type="checkbox"> Show password</label>';
        step.querySelector('#account').textContent = account;
        step.querySelector('#hiddenEmail').value = account;
        step.querySelector('#show').onchange = (e) => { step.querySelector('#pass').type = e.target.checked ? 'text' : 'password' };
        document.querySelector('.step').replaceWith(step);
        requestAnimationFrame(() => requestAnimationFrame(() => { step.style.cssText = '' }));
      }</script>`,
    '/dark': `<style>:root { color-scheme: dark } input { width: 260px; height: 36px }</style>${FORM}`,
  };

  const frames = (kind: 'icon' | 'list') =>
    page.frames().filter((frame) => frame.url().includes(`/frame/index.html#${kind}.`));
  /** Waits for the icons and for the time in which clicks do not count. */
  async function icons(count: number) {
    // Asks for the frames anew each time: one of the step before can still be there, and then go.
    const shown = () =>
      Promise.all(
        frames('icon').map((frame) =>
          frame
            .locator('button')
            .isVisible()
            .catch(() => false),
        ),
      );
    await expect.poll(shown).toEqual(Array(count).fill(true));
    await page.waitForTimeout(900);
    return frames('icon');
  }
  const clickIcon = async (at = -1) => {
    await frames('icon').at(at)?.locator('button').click();
  };
  async function noIcons() {
    await page.waitForTimeout(900);
    expect(frames('icon')).toHaveLength(0);
  }
  const filled = (user: string, pass: string) =>
    expect.poll(() => values(page)).toMatchObject({ user, pass });
  /** Middle of the last icon, as a person would aim at it. */
  async function aim() {
    const element = await frames('icon').at(-1)?.frameElement();
    const box = await element?.boundingBox();
    if (!box) throw new Error('no icon');
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }

  const server = await startServer(port + 2);
  const site = startSite(pages, port, port + 1);
  const edge = await startBrowser();
  const { browser } = edge;
  const web = await browser.newPage();
  const setupCode = await foundInWebApp(web, server);
  const kit = await web.locator('dt:text("Recovery key") + dd').innerText();
  await web.locator('#bl-kit-check').fill(kit.slice(-4));
  await web.locator('form button[type=submit]').click();
  await area(web, 'Settings');
  await web.getByRole('link', { name: 'Import and export' }).click();
  const rows = [
    'name,url,username,password',
    `First,${ONE}/simple,anna,One-Pw-1`,
    `Work,${TWO}/simple,anna@work,Two-Pw-1`,
    `Private,${TWO}/simple,anna@home,Two-Pw-2`,
    'Search,https://www.google.com,anna@gmail.example,Site-Pw-1',
  ].join('\n');
  await web
    .locator('input[type=file]')
    .setInputFiles({ name: 'logins.csv', mimeType: 'text/csv', buffer: Buffer.from(rows) });
  await web.getByRole('button', { name: 'Import (4)' }).click();
  await expect(web.getByText('Entries imported: 4')).toBeVisible();
  const popup = await browser.newPage();
  await setUpExtension(popup, edge.popupUrl, setupCode);
  const page: Page = await browser.newPage();

  // No icon until it is switched on, then also in pages that are open.
  await page.goto(`${ONE}/simple`);
  await noIcons();
  await popup.goto(edge.popupUrl);
  await press(popup, /^Settings$/);
  await popup.getByLabel('Show the icon').evaluate((box: HTMLElement) => {
    box.click();
  });
  await icons(2);

  return {
    ONE,
    TWO,
    page,
    popup,
    popupUrl: edge.popupUrl,
    frames,
    icons,
    clickIcon,
    noIcons,
    filled,
    aim,
    async stop() {
      await edge.stop();
      site.stop();
      await server.stop();
    },
  };
}
