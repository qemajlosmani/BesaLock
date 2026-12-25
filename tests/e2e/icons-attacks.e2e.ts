import { expect, test } from '@playwright/test';
import { startIcons } from './icons.ts';

const PORT = 18831;
type Icons = Awaited<ReturnType<typeof startIcons>>;
let { ONE, TWO, page, popupUrl, frames, icons, noIcons, filled, aim } = {} as Icons;
let stop: Icons['stop'];
test.beforeAll(async () => {
  ({ ONE, TWO, page, popupUrl, frames, icons, noIcons, filled, aim, stop } =
    await startIcons(PORT));
});
test.afterAll(() => stop());
test.beforeEach(() => page.bringToFront());

test('A24: other hosts get neither an icon nor a login', async () => {
  for (const origin of [`http://127.0.0.1:${PORT}`, `http://shop.localhost:${PORT}`]) {
    await page.goto(`${origin}/simple`);
    await noIcons();
  }
});

test('A25: no icon inside frames, not even in one of the right host', async () => {
  for (const path of ['/framed', '/foreign']) {
    await page.goto(`http://127.0.0.1:${PORT + 1}${path}`);
    await noIcons();
    await page.goto(`${ONE}${path}`);
    await noIcons();
  }
});

test('A33: clicks on an invisible, covered or just moved icon do nothing', async () => {
  const tricks: (() => void)[] = [
    () => {
      document.documentElement.style.opacity = '1';
      for (const host of document.querySelectorAll<HTMLElement>('[popover]'))
        host.style.setProperty('opacity', '0.01', 'important');
    },
    () => {
      // Looks like a picture, lets the click through.
      const cover = document.createElement('div');
      cover.popover = 'manual';
      cover.style.cssText =
        'position:fixed;inset:0;width:100vw;height:100vh;margin:0;background:pink;pointer-events:none';
      document.body.append(cover);
      cover.showPopover();
    },
    () => {
      for (const host of document.querySelectorAll<HTMLElement>('[popover]'))
        host.style.setProperty('clip-path', 'inset(0 0 90% 0)', 'important');
    },
  ];
  for (const trick of tricks) {
    await page.goto(`${ONE}/simple`);
    await icons(2);
    const { x, y } = await aim();
    await page.evaluate(trick);
    await page.waitForTimeout(900);
    await page.mouse.click(x, y);
    await page.waitForTimeout(300);
    await filled('', '');
  }
  // Slides under the mouse right before the click.
  await page.goto(`${ONE}/simple`);
  await icons(2);
  await page.evaluate(() => {
    document.body.style.paddingTop = '120px';
  });
  await page.waitForTimeout(100);
  const { x, y } = await aim();
  await page.mouse.click(x, y);
  await page.waitForTimeout(300);
  await filled('', '');
  // The same click counts once the icon has been still for a moment.
  await page.waitForTimeout(700);
  await page.mouse.click(x, y);
  await filled('anna', 'One-Pw-1');
});

test('A34: a script of the page can neither click nor read the icon', async () => {
  await page.goto(`${TWO}/simple`);
  await icons(2);
  const seen = await page.evaluate(async () => {
    const hosts = [...document.querySelectorAll<HTMLElement>('[popover]')];
    const tried: string[] = [];
    for (const host of hosts) {
      host.click();
      for (const type of ['pointerdown', 'mousedown', 'mouseup', 'click'])
        host.dispatchEvent(new MouseEvent(type, { bubbles: true, composed: true }));
    }
    for (let i = 0; i < window.length; i++) {
      const frame = window[i] as Window;
      frame.postMessage({ frame: 'use', token: 'x' }, '*');
      try {
        tried.push(frame.document.body.innerHTML);
      } catch (error) {
        tried.push((error as Error).name);
      }
    }
    await new Promise((done) => setTimeout(done, 500));
    return { shadow: hosts.map((host) => host.shadowRoot), tried };
  });
  expect(seen.shadow).toEqual([null, null]);
  expect(seen.tried).toEqual([]);
  await filled('', '');
  expect(frames('list')).toHaveLength(0);
});

test('A35: a page learns only whether there is an icon for itself', async () => {
  const look = async (origin: string) => {
    await page.goto(`${origin}/simple`);
    await icons(2);
    return page.evaluate(() => ({
      // What differs between two sites with one and with two logins: nothing.
      hosts: [...document.querySelectorAll('[popover]')].map((host) => host.outerHTML),
      world: Object.keys(globalThis).filter((key) => /besa/i.test(key)),
      runtime: typeof (globalThis as { chrome?: { runtime?: unknown } }).chrome?.runtime,
    }));
  };
  const one = await look(ONE);
  expect(await look(TWO)).toEqual(one);
  expect(one.world).toEqual([]);
  expect(one.runtime).toBe('undefined');

  // The address under the extension's fixed name does not answer, so it cannot be searched for.
  const fixed = popupUrl.replace('/popup/', '/frame/');
  expect(
    await page.evaluate(
      (url) =>
        fetch(url).then(
          () => 'found',
          () => 'nothing',
        ),
      fixed,
    ),
  ).toBe('nothing');

  // Many forms that name other hosts do not bring out more than the first ones did.
  await page.goto(`http://127.0.0.1:${PORT}/simple`);
  await page.evaluate((origin) => {
    for (let i = 0; i < 30; i++) {
      const form = document.createElement('form');
      form.action = `${origin}/simple`;
      form.innerHTML = '<input name="user"><input type="password">';
      document.body.append(form);
    }
  }, ONE);
  await noIcons();
});

test('A35: a frame that the page makes from the same address stays empty', async () => {
  await page.goto(`${TWO}/simple`);
  const [icon] = await icons(2);
  const url = icon?.url().replace('#icon.', '#list.') ?? '';
  await page.evaluate((src) => {
    const frame = document.createElement('iframe');
    frame.src = src;
    document.body.append(frame);
  }, url);
  await page.waitForTimeout(800);
  for (const frame of frames('list')) expect(await frame.locator('li').count()).toBe(0);
});
