import { expect, type Browser, type Locator, type Page } from '@playwright/test';
import { PASSPHRASE, type startServer } from './server.ts';

/** Anything the browser complains about: refused scripts, broken pages. */
export function watch(page: Page, errors: string[]): Page {
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return page;
}
export async function choosePassphrase(page: Page): Promise<void> {
  await page.locator('input[type=password]').first().waitFor();
  for (const field of await page.locator('input[type=password]').all())
    await field.fill(PASSPHRASE);
  await page.getByRole('button', { name: 'Continue' }).click();
}
export async function saveKit(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { name: 'Save your recovery kit' })).toBeVisible();
  const key = await page.locator('dt:text("Recovery key") + dd').innerText();
  await page.locator('#bl-kit-check').fill(key.slice(-4));
  await page.locator('form button[type=submit]').click();
}
/** The steps of a new company up to the recovery kit. */
export async function found(page: Page, code: string): Promise<void> {
  await page.getByRole('button', { name: 'Set up a company' }).click();
  await page.getByLabel('Company name').fill('Muster GmbH');
  await page.locator('[name=serverCode]').fill(code);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.locator('[name=email]').fill('anna@example.com');
  await choosePassphrase(page);
}
/** The bar with the areas. On a phone some of them are behind "More". */
export async function area(page: Page, name: string): Promise<void> {
  const bar = page.getByRole('navigation', { name: /^(Areas|Bereiche)$/ });
  // A count can follow the name.
  const link = { name: new RegExp(`^${name}( \\d+)?$`) };
  // After a change of the window's size the bar is built anew. Wait for the one that belongs to it.
  const narrow = (page.viewportSize()?.width ?? 1280) <= 960;
  await expect(bar.getByRole('button', { name: /^(More|Mehr)/ })).toHaveCount(narrow ? 1 : 0);
  // After a change of the language the names follow a moment later. They are in the bar or in "More".
  await page
    .locator('.bar, #bl-more')
    .getByRole('link', { ...link, includeHidden: true })
    .waitFor({ state: 'attached' });
  if ((await bar.getByRole('link', link).count()) > 0) {
    await bar.getByRole('link', link).click();
    return;
  }
  await bar.getByRole('button', { name: /^(More|Mehr)/ }).click();
  await page.locator('#bl-more').getByRole('link', link).click();
}
/** A vault or group in the column beside the bar. */
export const vault = (page: Page, name: string): Promise<void> =>
  page.locator('#bl-menu').getByText(name, { exact: true }).click();

/** A new company on a server of its own. */
export async function setUp(
  browser: Browser,
  own: Awaited<ReturnType<typeof startServer>>,
  errors: string[],
): Promise<Page> {
  const page = watch(await (await browser.newContext()).newPage(), errors);
  await page.goto(own.origin);
  await found(page, own.code);
  await saveKit(page);
  return page;
}
export async function importTable(page: Page, table: string, rows: number): Promise<void> {
  await area(page, 'Settings');
  await page.getByRole('link', { name: 'Import and export' }).click();
  await page.locator('#bl-file').setInputFiles({
    name: 'table.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(table),
  });
  await page.getByRole('button', { name: `Import (${rows})` }).click();
  await expect(page.getByText(`Entries imported: ${rows}`)).toBeVisible();
}

/** Picks a choice from one of our dropdowns, which are no HTML selects. */
export async function choose(page: Page | Locator, label: string, choice: string): Promise<void> {
  await page.getByRole('combobox', { name: label }).click();
  await page.getByRole('option', { name: choice, exact: true }).click();
}

/** Picks one of a few choices that are all in view. */
export async function pick(page: Page, label: string, choice: string): Promise<void> {
  const group = page.getByRole('radiogroup', { name: label });
  await group.getByRole('radio', { name: choice, exact: true }).click();
}

/** Something behind the three dots of the entry that is shown. */
export async function entryMenu(page: Page, action: 'Move' | 'Delete'): Promise<void> {
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.locator('bl-entry-detail').getByRole('button', { name: action, exact: true }).click();
}
