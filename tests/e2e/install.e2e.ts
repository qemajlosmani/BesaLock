import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { build } from 'esbuild';
import { startServer } from './server.ts';
import { area, pick, setUp, watch } from './web.ts';

const root = resolve(import.meta.dirname, '../..');
const built = process.env['BESALOCK_TEST_WEB'] ?? join(root, 'apps/web/dist/browser');

test('the browser finds nothing that stands against installing, in both languages', async ({
  browser,
}) => {
  const server = await startServer(18873);
  try {
    const errors: string[] = [];
    const page = await setUp(browser, server, errors);
    const devtools = await page.context().newCDPSession(page);
    const manifest = async () => {
      const { data, errors: wrong } = await devtools.send('Page.getAppManifest');
      expect(wrong).toEqual([]);
      return JSON.parse(data ?? '{}') as {
        lang: string;
        icons: { src: string; sizes: string }[];
      };
    };
    const { installabilityErrors } = await devtools.send('Page.getInstallabilityErrors');
    // A test runs in a private window, where nothing can be installed. Nothing else may be wrong.
    expect(installabilityErrors.map(({ errorId }) => errorId)).toEqual(['in-incognito']);
    const { lang, icons } = await manifest();
    expect(lang).toBe('en');
    for (const { src, sizes } of icons) {
      const image = await page.evaluate(async (address) => {
        const picture = new Image();
        picture.src = address;
        await picture.decode();
        return `${picture.width}x${picture.height}`;
      }, src);
      expect(image, src).toBe(sizes);
    }
    await area(page, 'Settings');
    await pick(page, 'Language', 'Deutsch');
    await expect.poll(async () => (await manifest()).lang).toBe('de');
    // Only while the browser offers it.
    const button = page.getByRole('button', { name: 'App installieren' });
    await expect(button).toHaveCount(0);
    await page.evaluate(() => {
      const event = new Event('beforeinstallprompt', { cancelable: true });
      Object.assign(event, {
        prompt: () => {
          document.title = 'asked';
          return Promise.resolve({ outcome: 'accepted' });
        },
      });
      dispatchEvent(event);
      if (!event.defaultPrevented) document.title = 'would ask by itself';
    });
    await button.click();
    await expect(page).toHaveTitle('asked');
    await expect(button).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await server.stop();
  }
});

test('without its server the app says so, and comes back when it runs again', async ({
  browser,
}) => {
  const folder = mkdtempSync(join(tmpdir(), 'besalock-e2e-'));
  cpSync(built, folder, { recursive: true });
  await build({
    entryPoints: [join(root, 'apps/web/sw/sw.ts')],
    tsconfig: join(root, 'apps/web/sw/tsconfig.json'),
    outfile: join(folder, 'sw.js'),
    bundle: true,
    define: { BESALOCK_RELEASE_KEY: '""' },
  });
  expect(readFileSync(join(folder, 'sw.js'), 'utf8')).toContain('node besalock.ts');
  let server = await startServer(18874, folder);
  try {
    const page = watch(await (await browser.newContext({ locale: 'de' })).newPage(), []);
    await page.goto(server.origin);
    await page.evaluate(async () => {
      await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
    });
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Was möchtest du tun?');
    await server.stop();
    await page.reload();
    await expect(page.getByRole('heading')).toHaveText('BesaLock erreicht seinen Server nicht');
    await page.screenshot({ path: test.info().outputPath('no-server.png') });
    server = await startServer(18874, folder);
    await page.getByRole('link', { name: 'Noch einmal versuchen' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Was möchtest du tun?');
  } finally {
    await server.stop();
    rmSync(folder, { recursive: true, force: true });
  }
});
