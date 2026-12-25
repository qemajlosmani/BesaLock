import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, expect, type Page } from '@playwright/test';
import { NO_LEAK_SERVICE } from './leaks.ts';
import { PASSPHRASE } from './server.ts';
import { found } from './web.ts';

/** A website with made-up pages, on one or more ports. */
export function startSite(pages: Record<string, string>, ...ports: number[]) {
  const servers = ports.map((port) =>
    createServer((request, response) => {
      response.setHeader('content-type', 'text/html');
      const path = (request.url ?? '').split('?')[0] ?? '';
      response.end(`<!doctype html>${pages[path] ?? ''}`);
    }).listen(port),
  );
  return {
    stop: () => {
      for (const server of servers) server.close();
    },
  };
}

/** Edge with the built extension in a profile of its own. */
export async function startBrowser() {
  const folder = mkdtempSync(join(tmpdir(), 'besalock-ext-'));
  // Nobody can answer the browser's own permission question in a test, so this copy has it.
  const copy = join(folder, 'extension');
  cpSync(resolve(import.meta.dirname, '../../apps/extension/dist'), copy, { recursive: true });
  const file = join(copy, 'manifest.json');
  const manifest = JSON.parse(readFileSync(file, 'utf8')) as {
    optional_host_permissions: string[];
  };
  const access = { host_permissions: manifest.optional_host_permissions };
  writeFileSync(file, JSON.stringify({ ...manifest, ...access }));
  // Clicks of a test do not count as input. On a computer nobody touches, the extension would lock
  // itself in the middle of a test, so this copy waits four hours, the longest Chrome allows.
  const script = join(copy, 'background.js');
  const [before, after, ...more] = readFileSync(script, 'utf8').split(
    'chrome.idle.setDetectionInterval(LOCK_AFTER)',
  );
  if (before === undefined || after === undefined || more.length > 0)
    throw new Error('The lock after ten minutes is not where the tests expect it.');
  writeFileSync(script, `${before}chrome.idle.setDetectionInterval(14_400)${after}`);
  const browser = await chromium.launchPersistentContext(join(folder, 'profile'), {
    channel: 'msedge',
    locale: 'en-GB',
    args: [`--disable-extensions-except=${copy}`, `--load-extension=${copy}`, NO_LEAK_SERVICE],
    ignoreDefaultArgs: ['--disable-extensions'],
  });
  const worker =
    browser.serviceWorkers()[0] ??
    (await browser.waitForEvent('serviceworker', { timeout: 15_000 }));
  return {
    browser,
    popupUrl: new URL('/popup/index.html', worker.url()).href,
    async stop() {
      await browser.close();
      rmSync(folder, { recursive: true, force: true });
    },
  };
}

/** Makes an account in the web app and returns the code for the next device. */
export async function foundInWebApp(web: Page, server: { origin: string; code: string }) {
  await web.goto(server.origin);
  await found(web, server.code);
  return web.locator('dt:text("Setup code") + dd').innerText();
}

export async function setUpExtension(popup: Page, popupUrl: string, setupCode: string) {
  await popup.goto(`${popupUrl}#setup`);
  await popup.locator('#bl-code').fill(setupCode);
  await popup.locator('#bl-pass').fill(PASSPHRASE);
  await popup.getByRole('button', { name: 'Continue' }).click();
  await expect(popup.getByRole('button', { name: 'Lock' })).toBeVisible({ timeout: 15_000 });
}

/** Clicks without bringing the popup's tab to the front. */
export const press = (popup: Page, name: RegExp) =>
  popup.getByRole('button', { name }).evaluate((button: HTMLElement) => {
    button.click();
  });
export const values = (page: Page) =>
  page.evaluate(() =>
    Object.fromEntries([...document.querySelectorAll('input')].map((i) => [i.id, i.value])),
  );
