import { expect, test, type Locator, type Page } from '@playwright/test';
import { startServer } from './server.ts';
import { area, choose, entryMenu, importTable, pick, setUp } from './web.ts';

/** Sizes of the design reference, weos_frontend (_variables.scss), at 16 px per rem. */
const REFERENCE = {
  button: {
    fontSize: '13px',
    fontWeight: '500',
    padding: '8px 16px',
    borderRadius: '6px',
    borderTopWidth: '1px',
  },
  field: {
    fontSize: '13px',
    lineHeight: '18.2px',
    padding: '8px 12px',
    borderRadius: '6px',
    borderTopWidth: '1px',
  },
  label: { fontSize: '13px', fontWeight: '500', marginBottom: '4px' },
  iconButton: { width: '36px', height: '36px', borderRadius: '6px' },
  option: { fontSize: '13px', padding: '8px 12px', borderRadius: '6px' },
  list: { borderRadius: '0px 0px 8px 8px', borderTopWidth: '1px' },
  message: { fontSize: '13px', padding: '10px 16px', borderRadius: '6px' },
  badge: { fontSize: '11px', fontWeight: '500', borderTopWidth: '1px' },
};

let server: Awaited<ReturnType<typeof startServer>>;
let page: Page;
const errors: string[] = [];
test.beforeAll(async ({ browser }) => {
  server = await startServer(18816);
  page = await setUp(browser, server, errors);
  await page.setViewportSize({ width: 1366, height: 768 });
  await importTable(page, 'name,url,username,password\nMail,https://m.example,anna,short1\n', 1);
});
test.afterAll(() => server.stop());

const looks = async (element: Locator, wanted: Record<string, string>) => {
  for (const [name, value] of Object.entries(wanted))
    await expect(element).toHaveCSS(
      name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`),
      value,
    );
};
const picture = async (name: string) => {
  for (const colorScheme of ['dark', 'light'] as const) {
    await page.emulateMedia({ colorScheme });
    await page.waitForTimeout(200);
    await page.screenshot({ path: test.info().outputPath(`${name}-${colorScheme}.png`) });
  }
};

test('sizes are those of the design reference', async () => {
  await area(page, 'All entries');
  await looks(page.locator('bl-entry-list .badge').first(), REFERENCE.badge);
  await picture('list');
  await page.getByRole('button', { name: 'New group in Private' }).click();
  await page.getByLabel('Name of the group').fill('Shops');
  await page.keyboard.press('Enter');
  await area(page, 'All entries');
  await page.getByRole('button', { name: 'New entry' }).click();
  await looks(page.getByRole('button', { name: 'Cancel' }), REFERENCE.button);
  await looks(page.getByRole('button', { name: 'Save' }), REFERENCE.button);
  await looks(page.locator('#bl-tags'), REFERENCE.field);
  await looks(page.locator('label[for=bl-tags]'), REFERENCE.label);
  await page.getByRole('button', { name: 'Add website' }).click();
  await looks(page.getByRole('button', { name: 'Remove website' }).first(), REFERENCE.iconButton);
  const [field, button, dropdown] = await Promise.all(
    [
      page.locator('#bl-tags'),
      page.getByRole('button', { name: 'Save' }),
      page.locator('.ng-select-container').first(),
    ].map((element) => element.boundingBox()),
  );
  expect(dropdown?.height).toBeCloseTo(field?.height ?? 0, 0);
  expect(button?.height).toBeCloseTo(field?.height ?? 0, 0);
  await page.getByRole('combobox', { name: 'Group' }).click();
  await looks(page.locator('.ng-dropdown-panel'), REFERENCE.list);
  await looks(page.locator('.ng-option').first(), REFERENCE.option);
  await picture('form');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('#bl-title')).toHaveAttribute('aria-invalid', 'true');
  await picture('form-error');
  await expect(page.locator('#bl-title')).toBeFocused();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.locator('bl-confirm').getByRole('button').last().click();
});

test('the dropdown works with the keyboard, and Escape closes only the list', async () => {
  await page.getByRole('button', { name: 'New entry' }).click();
  const group = page.getByRole('combobox', { name: 'Group' });
  await expect(group).toHaveAccessibleDescription('Directly in the vault');
  await group.focus();
  await page.keyboard.press('Space');
  await expect(page.getByRole('option')).toHaveCount(2);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(group).toHaveAccessibleDescription('Shops');
  await page.keyboard.press('Space');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('option')).toHaveCount(0);
  await expect(group).toBeVisible();
  // The next one is meant for the form, which asks before it throws the change away.
  await page.keyboard.press('Escape');
  await page.locator('bl-confirm').getByRole('button').last().click();
  await expect(group).toBeHidden();
});

test('it opens inside a dialog, and Escape leaves the dialog open', async () => {
  await area(page, 'People');
  await page.locator('#bl-new-vault').fill('Workshop');
  await page.locator('form:has(#bl-new-vault) button').click();
  await expect(page.getByRole('heading', { name: 'Workshop' })).toBeVisible();
  await picture('people');
  await area(page, 'All entries');
  await page.locator('bl-entry-list').getByRole('button', { name: 'Mail' }).click();
  await picture('details');
  await entryMenu(page, 'Move');
  await page.getByRole('button', { name: /another vault/ }).click();
  const vault = page.getByRole('combobox', { name: 'Vault' });
  await vault.click();
  await expect(page.getByRole('option', { name: 'Workshop' })).toBeVisible();
  await picture('dialog');
  await vault.press('Escape');
  await expect(page.getByRole('option')).toHaveCount(0);
  await expect(vault).toBeVisible();
  await choose(page, 'Vault', 'Workshop');
  await page.keyboard.press('Escape');
  await expect(vault).toBeHidden();
  await entryMenu(page, 'Delete');
  await picture('question');
  await page.locator('bl-confirm').getByRole('button', { name: 'Cancel' }).click();
});

test('settings, hints and showing a passphrase', async () => {
  await area(page, 'Settings');
  await pick(page, 'Language', 'Deutsch');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Einstellungen');
  await pick(page, 'Sprache', 'English');
  await page.getByRole('button', { name: 'Change passphrase' }).click();
  await page.locator('#bl-current').fill('visible?');
  await page.locator('.field-box:has(#bl-current) button').click();
  await expect(page.locator('#bl-current')).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Hide Passphrase' }).click();
  await expect(page.locator('#bl-current')).toHaveAttribute('type', 'password');
  await picture('settings');
  await page.getByRole('link', { name: 'Devices and activity' }).click();
  await picture('devices');
  await page.getByRole('link', { name: 'Import and export' }).click();
  await picture('transfer');
  await area(page, 'Generator');
  await picture('generator');
  await area(page, 'Notifications');
  await picture('notifications');
  await area(page, 'All entries');
  const add = page.getByRole('button', { name: 'New group in Private' });
  await add.hover();
  await expect(page.locator('.bl-tip')).toHaveText('New group');
  await add.click();
  await expect(page.locator('.bl-tip')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await area(page, 'Security');
  await picture('security');
  await page.setViewportSize({ width: 390, height: 844 });
  await area(page, 'Settings');
  await picture('phone-settings');
  expect(errors).toEqual([]);
});

test('appearance and language are chosen with the arrow keys, and fit on a phone', async () => {
  await page.setViewportSize({ width: 375, height: 812 });
  await area(page, 'Settings');
  const look = page.getByRole('radiogroup', { name: 'Appearance' });
  const system = look.getByRole('radio', { name: 'Like the system' });
  await expect(system).toBeChecked();
  await system.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(look.getByRole('radio', { name: 'Dark' })).toBeChecked();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  // One stop for each group: the next one is the language.
  await page.keyboard.press('Tab');
  await expect(page.getByRole('radio', { name: 'English' })).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Einstellungen');
  await expect(page.getByRole('radio', { name: 'Deutsch' })).toBeFocused();
  await picture('phone-radios');
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(wide).toBeLessThanOrEqual(375);
  await pick(page, 'Sprache', 'English');
  await pick(page, 'Appearance', 'Like the system');
  await page.setViewportSize({ width: 1366, height: 768 });
  await picture('radios');
  expect(errors).toEqual([]);
});
