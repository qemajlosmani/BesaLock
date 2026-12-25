import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { foundInWebApp, startBrowser } from './extension.ts';
import { KINDS, lookInStates, lookOf, type Looks } from './field-look.ts';
import { startServer } from './server.ts';
import { area, saveKit, watch } from './web.ts';

/** Measured in weos_frontend, with all its styles and those of its libraries. */
const REFERENCE = JSON.parse(
  readFileSync(new URL('field-look.json', import.meta.url), 'utf8'),
) as Looks;

test.describe.configure({ mode: 'serial' });
let server: Awaited<ReturnType<typeof startServer>>;
let edge: Awaited<ReturnType<typeof startBrowser>>;
let page: Page;
const errors: string[] = [];
test.beforeAll(async () => {
  server = await startServer(18872);
  edge = await startBrowser();
  page = watch(await edge.browser.newPage(), errors);
  await page.setViewportSize({ width: 1366, height: 820 });
});
test.afterAll(async () => {
  await edge.stop();
  await server.stop();
});

const STATES = [
  ['normal', ''],
  ['filled', 'value="Text"'],
  ['disabled', 'disabled value="Text"'],
  ['read-only', 'readonly value="Text"'],
  ['error', 'aria-invalid="true"'],
] as const;
const field = (kind: string, tag: string, classes: string, before = '', after = '') =>
  STATES.map(
    ([state, set]) =>
      `<td>${before}<${tag} data-look="${kind} ${state}" class="input ${classes}" ${set} ${kind === 'password' ? 'type="password"' : ''} placeholder="Placeholder">${tag === 'textarea' ? '</textarea>' : ''}${after}</td>`,
  );
const icon = (d: string, size: number) =>
  `<bl-icon class="inline-flex flex-none"><svg width="${String(size)}" height="${String(size)}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="${d}"/></svg></bl-icon>`;
const EYE =
  'M10 12a2 2 0 1 0 4 0a2 2 0 0 0 -4 0 M21 12c-2.4 4 -5.4 6 -9 6c-3.6 0 -6.6 -2 -9 -6c2.4 -4 5.4 -6 9 -6c3.6 0 6.6 2 9 6';
const dropdown = (state: string, classes: string, set = '') =>
  `<td><div class="ng-select ng-select-single ${classes}" ${set}><div data-look="dropdown ${state}" class="ng-select-container ng-has-value"><div class="ng-value-container"><div class="ng-value"><span class="ng-value-label">Text</span></div><div class="ng-input"><input class="input-none" readonly></div></div><span class="ng-arrow-wrapper"></span></div></div></td>`;
const check = (kind: string, type: string, classes: string) =>
  [
    ['normal', ''],
    ['checked', 'checked'],
    ['disabled', 'disabled'],
  ].map(
    ([state, set]) =>
      `<td><label class="choice"><input data-look="${kind} ${state}" type="${type}" class="check ${classes}" ${set}>Text</label></td>`,
  );
const option = (state: string, classes: string) =>
  `<div data-look="option ${state}" class="ng-option ${classes}"><span class="ng-option-label">Text</span></div>`;
const ROWS = [
  field('text', 'input', ''),
  field('large text', 'input', 'input-large'),
  field(
    'password',
    'input',
    '',
    '<div class="field-box">',
    `<button type="button" class="field-action">${icon(EYE, 14)}</button></div>`,
  ),
  field(
    'search',
    'input',
    '',
    '<div class="field-box field-search">',
    `${icon('M3 10a7 7 0 1 0 14 0a7 7 0 1 0 -14 0 M21 21l-6 -6', 16)}</div>`,
  ),
  field('multi-line', 'textarea', 'area'),
  [
    dropdown('normal', ''),
    dropdown('focus', 'ng-select-focused'),
    dropdown('disabled', 'ng-select-disabled'),
    dropdown('error', '', 'aria-invalid="true"'),
  ],
  [
    `<td colspan="5" class="cdk-overlay-pane" style="position:static;display:table-cell"><div data-look="list normal" style="width:260px" class="ng-dropdown-panel ng-select-bottom"><div class="ng-dropdown-panel-items"><div>${option('normal', '')}${option('marked', 'ng-option-marked')}${option('selected', 'ng-option-selected')}${option('disabled', 'ng-option-disabled')}</div></div></div></td>`,
  ],
  check('checkbox', 'checkbox', ''),
  check('radio', 'radio', 'radio'),
  check('switch', 'checkbox', 'switch'),
];

test('every field looks exactly like in the reference, in every state, light and dark', async () => {
  await foundInWebApp(page, server);
  await saveKit(page);
  // This page has dropdowns, so the styles of the library are there too.
  await area(page, 'Settings');
  await page.locator('ng-select').first().waitFor();
  await page.evaluate((rows) => {
    const sheet = document.createElement('div');
    sheet.id = 'sheet';
    sheet.className = 'bg-page text-ink';
    sheet.setAttribute('style', 'position:fixed;inset:0;z-index:99;padding:24px');
    sheet.innerHTML = `<table style="border-spacing:16px;border-collapse:separate;width:1300px">${rows
      .map((cells) => `<tr>${cells.join('')}</tr>`)
      .join('')}</table>`;
    document.body.append(sheet);
  }, ROWS);
  const sheet = page.locator('#sheet');
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await page.mouse.move(0, 0);
    await page.waitForTimeout(300);
    await page.screenshot({ path: test.info().outputPath(`fields-${theme}.png`) });
    const own = await lookInStates(page, sheet, KINDS);
    for (const kind of KINDS)
      for (const [state, values] of Object.entries(REFERENCE[theme][kind] ?? {})) {
        const wanted = { ...values };
        const look = { ...own[kind]?.[state] };
        // Different on purpose: in the reference it lies on top of the eye and the magnifier.
        if (kind === 'password' || kind === 'search') delete wanted['sign'];
        // An open list is as high as its entries, and only its entries hold text.
        if (kind === 'list')
          for (const name of ['height', 'opacity', 'text size']) {
            look[name] = '';
            wanted[name] = '';
          }
        expect.soft(look, `${theme}, ${kind}, ${state}`).toEqual(wanted);
      }
    expect(Object.keys(own)).toEqual([...KINDS]);
  }
  await page.emulateMedia({ colorScheme: 'light' });
  await sheet.evaluate((node) => {
    node.remove();
  });
});

/** Fields where they are really used: another rule could win there. */
async function usedFields(on: Page): Promise<number> {
  await on.mouse.move(0, 0);
  await on.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  const all = on.locator(
    '.input:visible:not(.sr-only\\!, :disabled, [readonly], [aria-invalid=true]), .ng-select:not(.ng-select-disabled) .ng-select-container:visible',
  );
  const count = await all.count();
  for (let i = 0; i < count; i++) {
    const one = all.nth(i);
    const kind = await one.evaluate((node) =>
      node.matches('.ng-select-container')
        ? 'dropdown'
        : node.matches('.input-large')
          ? 'large text'
          : node.matches('textarea')
            ? 'multi-line'
            : node.matches('.field-search > *')
              ? 'search'
              : node.matches('.field-box > *')
                ? 'password'
                : 'text',
    );
    const wanted = { ...REFERENCE.light[kind]?.['normal'] };
    const look = await lookOf(one);
    // Large fields can have a button too, and a text grows with its content.
    for (const name of [
      ...(kind === 'large text' ? ['padding'] : []),
      ...(kind === 'multi-line' ? ['height'] : []),
      // The field for a file is a label around the browser's own one.
      ...('placeholder' in look ? [] : ['placeholder', 'height']),
    ]) {
      look[name] = '';
      wanted[name] = '';
    }
    expect
      .soft(look, `${on.url()} ${(await one.getAttribute('id')) ?? String(i)}`)
      .toEqual({ ...wanted, ...(kind === 'dropdown' ? { placeholder: '', height: '' } : {}) });
  }
  return count;
}

test('the fields in use have the same look', async () => {
  let count = 0;
  for (const name of ['Settings', 'People', 'Generator', 'All entries']) {
    await area(page, name);
    if (name === 'Settings')
      for (const open of ['Change passphrase', 'Add passkey'])
        await page.getByRole('button', { name: open }).click();
    await page.waitForTimeout(200);
    count += await usedFields(page);
  }
  await page.getByRole('button', { name: 'New entry' }).click();
  await page.locator('#bl-title').waitFor();
  count += await usedFields(page);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Lock' }).click();
  await page.locator('#bl-passphrase').waitFor();
  count += await usedFields(page);
  const popup = watch(await edge.browser.newPage(), errors);
  await popup.setViewportSize({ width: 420, height: 700 });
  await popup.goto(`${edge.popupUrl}#setup`);
  await popup.locator('#bl-code').waitFor();
  count += await usedFields(popup);
  await popup.screenshot({ path: test.info().outputPath('popup.png') });
  expect(count).toBeGreaterThan(15);
  expect(errors).toEqual([]);
});
