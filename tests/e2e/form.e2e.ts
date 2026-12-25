import { expect, test, type Page } from '@playwright/test';
import { startServer } from './server.ts';
import { area, importTable, setUp } from './web.ts';

let server: Awaited<ReturnType<typeof startServer>>;
let page: Page;
const errors: string[] = [];
test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({ browser }) => {
  server = await startServer(18892);
  page = await setUp(browser, server, errors);
  await page.setViewportSize({ width: 1366, height: 768 });
  await importTable(page, 'name,url,username,password\nMail,https://m.example,mia,short1\n', 1);
  await area(page, 'All entries');
});
test.afterAll(async () => {
  await server.stop();
  expect(errors).toEqual([]);
});

const field = (id: string) => page.locator(`#bl-field-${id}`);
const type = (name: string) => page.getByRole('radio', { name });
const newEntry = () => page.getByRole('button', { name: 'New entry' }).click();
const discard = async () => {
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.locator('bl-confirm').getByRole('button', { name: 'Discard' }).click();
  await expect(page.locator('#bl-title')).toHaveCount(0);
};

test('the title comes first, and another type does not lose what was typed', async () => {
  await newEntry();
  await expect(page.locator('#bl-title')).toBeFocused();
  await page.keyboard.type('Garden shop');
  await page.keyboard.press('Tab');
  await expect(field('username')).toBeFocused();
  await page.keyboard.type('mia.berg');
  await type('Login').focus();
  await page.keyboard.press('ArrowRight');
  await expect(type('Note')).toBeChecked();
  await expect(field('username')).toHaveCount(0);
  await expect(page.locator('#bl-title')).toHaveValue('Garden shop');
  await page.keyboard.press('ArrowRight');
  await expect(field('number')).toBeVisible();
  await type('Login').focus();
  await page.keyboard.press('Space');
  await expect(field('username')).toHaveValue('mia.berg');
  await discard();
});

/** Types at once, as a paste or another program would: no pause for the page to redraw. */
test('text typed right after a change of the form is never lost', async () => {
  await newEntry();
  const notes = page.locator('#bl-notes');
  const lost: string[] = [];
  for (let i = 0; i < 40; i++) {
    await page
      .locator('label.tile-choice')
      .nth(1 + (i % 2))
      .click();
    await notes.fill(`text ${i}`);
    await page.waitForTimeout(40);
    if ((await notes.inputValue()) !== `text ${i}`) lost.push(`notes ${i}`);
  }
  // The same in one go: the click, and then the text in whatever field is there.
  const at = async (name: string, change: string, target: string, value: string) => {
    await page.evaluate(
      ([click, id, text]) => {
        document.querySelector<HTMLElement>(click ?? '')?.click();
        const box = document.querySelector<HTMLInputElement>(id ?? '');
        if (box === null) return;
        box.value = text ?? '';
        box.dispatchEvent(new Event('input', { bubbles: true }));
      },
      [change, target, value],
    );
    await page.waitForTimeout(40);
    const now = await page
      .locator(target)
      .inputValue({ timeout: 1000 })
      .catch(() => 'gone');
    if (now !== value) lost.push(`${name}: ${now}`);
  };
  const tile = (n: number) => `label.tile-choice:nth-of-type(${n}) input`;
  await at('username', tile(1), '#bl-field-username', 'mia');
  await at('card number', tile(3), '#bl-field-number', '4711');
  await at('username again', tile(1), '#bl-field-username', 'mia.berg');
  // Removing the first address moves the second one up.
  const add = page.getByRole('button', { name: 'Add website' });
  await page.locator('#bl-url-0').fill('https://one.example');
  await add.click();
  await page.locator('#bl-url-1').fill('https://two.example');
  await add.click();
  await at('website', 'button[aria-label="Remove website"]', '#bl-url-1', 'https://three.example');
  await expect(page.locator('#bl-url-0')).toHaveValue('https://two.example');
  expect(lost).toEqual([]);
  await discard();
});

test('an empty title is suggested from the address, one that was typed stays', async () => {
  await newEntry();
  const address = page.locator('#bl-url-0');
  await address.fill('https://www.garden.example/login');
  await address.blur();
  await expect(page.locator('#bl-title')).toHaveValue('garden.example');
  await address.fill('https://tools.example');
  await address.blur();
  await expect(page.locator('#bl-title')).toHaveValue('tools.example');
  await page.locator('#bl-title').fill('Tools');
  await address.fill('https://other.example');
  await address.blur();
  await expect(page.locator('#bl-title')).toHaveValue('Tools');
  await discard();
});

test('says when a password is weak or used twice, but not because of the entry itself', async () => {
  await newEntry();
  await field('password').fill('short1');
  await expect(page.getByText('This password is easy to guess.')).toBeVisible();
  await expect(page.getByText('Already used in other entries: 1')).toBeVisible();
  await field('password').fill('nW4!pRt7-kLm2_xQz9vB');
  await expect(page.getByText('Already used')).toHaveCount(0);
  await expect(page.getByText('This password is easy to guess.')).toHaveCount(0);
  await discard();
  await page.locator('bl-entry-list').getByRole('button', { name: 'Mail' }).click();
  await page.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByText('This password is easy to guess.')).toBeVisible();
  await expect(page.getByText('Already used')).toHaveCount(0);
  await expect(page.getByRole('radio')).toHaveCount(0);
  await page.getByRole('button', { name: 'Cancel' }).click();
});

test('Save stays in view, Ctrl and Enter save, and the favourite is kept', async () => {
  await newEntry();
  await page.locator('#bl-title').fill('Garden shop');
  await page.getByRole('button', { name: 'More fields' }).click();
  await page.locator('#bl-new-field').fill('Customer number');
  await page.locator('#bl-new-field').press('Enter');
  await page.getByLabel('Customer number', { exact: true }).fill('4711');
  await page.locator('#bl-new-field').scrollIntoViewIfNeeded();
  await expect(page.getByRole('button', { name: 'Save' })).toBeInViewport();
  await page
    .getByRole('switch', { name: 'Favourite' })
    .or(page.getByLabel('Favourite'))
    .last()
    .check();
  await page.locator('#bl-notes').fill('Weekdays only');
  await page.keyboard.press('Control+Enter');
  await expect(page.getByRole('heading', { name: 'Garden shop' })).toBeInViewport();
  await expect(page.getByText('4711')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove from favourites' })).toBeVisible();
});

test('fits everywhere, and the buttons are never below the title', async () => {
  await page.getByRole('button', { name: 'Edit' }).click();
  for (const width of [375, 768, 1024, 1366, 1920]) {
    await page.setViewportSize({ width, height: 800 });
    const over = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(over).toBe(0);
    const [title, save] = await Promise.all([
      page.locator('#bl-title').boundingBox(),
      page.getByRole('button', { name: 'Save' }).boundingBox(),
    ]);
    expect(save?.y ?? 0).toBeLessThan((title?.y ?? 0) + (title?.height ?? 0));
    expect((save?.x ?? 0) + (save?.width ?? 0)).toBeLessThanOrEqual(width);
  }
});

test('changing an entry moves nothing: the same column, and the list stays', async () => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.getByRole('button', { name: 'Cancel' }).click();
  const places = async () => {
    const boxes = await Promise.all(
      ['bl-tile.tile-large', '.card-box', 'bl-entry-list'].map((part) =>
        page.locator(part).first().boundingBox(),
      ),
    );
    return boxes.map((box) => [box?.x, box?.y, box?.width].map((n) => Math.round(n ?? -1)));
  };
  await expect(page.locator('bl-entry-detail')).toBeVisible();
  const view = await places();
  await page.getByRole('button', { name: 'Edit' }).click();
  await expect(page.locator('#bl-title')).toBeFocused();
  expect(await places()).toEqual(view);
  await page.getByRole('button', { name: 'Cancel' }).click();
});

test('one background: only lines divide the areas, light and dark', async () => {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    const seen = await page.evaluate(() => {
      // What is really behind a point: the first background that is not see-through.
      const behind = (x: number, y: number) => {
        let part = document.elementFromPoint(x, y);
        while (part !== null) {
          const colour = getComputedStyle(part).backgroundColor;
          if (colour !== 'rgba(0, 0, 0, 0)') return colour;
          part = part.parentElement;
        }
        return null;
      };
      const boxes = [...document.querySelectorAll('.card, .card-box, .page-head')];
      return {
        backgrounds: [...new Set([2, 200, 500, 1000].map((x) => behind(x, 620)))],
        shadows: boxes.filter((box) => getComputedStyle(box).boxShadow !== 'none').length,
        lines: boxes.filter((box) => getComputedStyle(box).borderTopWidth === '1px').length,
      };
    });
    expect(seen.backgrounds, colorScheme).toHaveLength(1);
    expect(seen.shadows).toBe(0);
    expect(seen.lines).toBeGreaterThan(0);
  }
  await page.emulateMedia({ colorScheme: 'light' });
});

test('the menu of an entry works with the keyboard and gives the focus back', async () => {
  const dots = page.getByRole('button', { name: 'More actions' });
  await dots.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Move', exact: true })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('button', { name: 'Delete', exact: true })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('button', { name: 'Move', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dots).toBeFocused();
  await expect(page.getByRole('button', { name: 'Move', exact: true })).toBeHidden();
});
