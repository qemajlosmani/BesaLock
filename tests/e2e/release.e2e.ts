import { execFile, spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { VERSION } from '@besalock/core';
import { newReleaseSeed, signingPublicKey, toBase64Url } from '@besalock/crypto';
import { usedBy } from '@besalock/release/in-use';
import { signRelease } from '@besalock/release/keys';
import { expect, test, type Page } from '@playwright/test';
import { watch } from './web.ts';

/** The finished release as people get it, signed with a key that exists only for this run. */
const root = resolve(import.meta.dirname, '../..');
const PORT = 18863;
const origin = `http://localhost:${PORT}`;
const folder = mkdtempSync(join(tmpdir(), 'besalock-release-'));
const release = join(folder, 'release');
const data = join(folder, 'data');
const env = { ...process.env, BESALOCK_PORT: String(PORT), BESALOCK_DATA: data };
const seed = newReleaseSeed();
let server: ChildProcess;

interface Files {
  path: string;
  size: number;
  sha256: string;
}
const listFile = join(release, 'web/release.json');
const read = () =>
  JSON.parse((JSON.parse(readFileSync(listFile, 'utf8')) as { list: string }).list) as {
    version: string;
    files: Files[];
  };
const unsigned = (list: object) => JSON.stringify({ list: JSON.stringify(list), signature: null });
/** Lists what lies in the folder now, under any version. */
const offer = (version: string, key: typeof seed | null = seed) => {
  const list = read();
  list.version = version;
  for (const file of list.files) {
    const bytes = readFileSync(join(release, file.path));
    file.size = bytes.length;
    file.sha256 = createHash('sha256').update(bytes).digest('hex');
  }
  writeFileSync(listFile, key === null ? unsigned(list) : signRelease(unsigned(list), key));
};
const command = (...args: string[]) =>
  spawnSync(process.execPath, [join(release, 'server.mjs'), ...args], { env, encoding: 'utf8' });

async function start(): Promise<string> {
  server = spawn(process.execPath, [join(release, 'server.mjs')], { env });
  return new Promise((done, failed) => {
    let output = '';
    server.stdout?.on('data', (part: Buffer) => {
      output += part.toString();
      if (output.includes('Backup written') || /Setup code: \S+[\s\S]*\n$/.test(output))
        done(output);
    });
    server.once('exit', () => {
      failed(new Error(output));
    });
  });
}
async function stop(): Promise<void> {
  if (server.exitCode !== null || server.signalCode !== null) return;
  const gone = new Promise((done) => server.once('exit', done));
  server.kill();
  await gone;
}

test.beforeAll(async () => {
  test.setTimeout(150_000);
  const key = join(folder, 'public-key.txt');
  writeFileSync(key, toBase64Url(signingPublicKey(seed)));
  await promisify(execFile)(process.execPath, [
    join(root, 'release/build.ts'),
    ...['--out', release, '--key', key],
  ]);
  writeFileSync(listFile, signRelease(readFileSync(listFile, 'utf8'), seed));
});
test.afterAll(async () => {
  await stop();
  rmSync(folder, { recursive: true, force: true });
});

test('nothing of the tests is in the release: no code, no made-up data, no source maps', () => {
  const files = readdirSync(release, { recursive: true, encoding: 'utf8' })
    .map((file) => file.replaceAll('\\', '/'))
    // The database library is taken as its makers publish it.
    .filter((file) => !file.startsWith('node_modules/'));
  expect(files.length).toBeGreaterThan(20);
  expect(
    files.filter((file) => /\.(test|spec|e2e)\.|\.map$|testing|vectors|\.db/.test(file)),
  ).toEqual([]);
  const texts = files.filter((file) => /\.(m?js|html|css|json|md|txt)$/.test(file));
  for (const file of texts)
    expect(readFileSync(join(release, file), 'utf8'), file).not.toMatch(
      /SampleClient|testServer|Muster GmbH|@example\.com|hK3-wQz8|gravel-Tulip/,
    );
});

test('the release starts, says what is wrong, backs up and restores', async () => {
  expect(await start()).toContain(`BesaLock ${VERSION} is running`);
  const backups = join(data, 'backups');
  await expect.poll(() => (existsSync(backups) ? readdirSync(backups).length : 0)).toBe(1);

  const second = command();
  expect(second.status).toBe(1);
  expect(second.stderr).toContain(`Port ${PORT} is taken`);

  const [backup = ''] = readdirSync(backups);
  const running = command('restore', join(backups, backup));
  expect(running.status).toBe(1);
  expect(running.stderr).toContain('still running');

  // A build never touches the folder a server runs from.
  const before = readFileSync(listFile, 'utf8');
  const build = spawnSync(
    process.execPath,
    [join(root, 'release/build.ts'), '--out', release, '--key', join(folder, 'public-key.txt')],
    { encoding: 'utf8' },
  );
  expect(build.status).toBe(1);
  expect(build.stderr).toContain(`is in use by process ${String(server.pid)}`);
  expect(existsSync(`${release}.unfinished`)).toBe(false);
  expect(readFileSync(listFile, 'utf8')).toBe(before);

  expect(command('backup').stdout).toContain('Backup written and checked');
  expect(readdirSync(backups)).toHaveLength(2);
  await stop();
  // The mark of a server that ended does not count.
  expect(usedBy(release)).toBeNull();
  const restored = command('restore', join(backups, backup));
  expect(restored.stdout).toContain('The backup is in place');
  expect(readdirSync(data).some((name) => name.startsWith('before-restore-'))).toBe(true);
  // No command empties the data.
  for (const word of ['reset', '--reset', 'delete']) expect(command(word).status).toBe(2);
  await start();
  expect((await fetch(`${origin}/v1/meta`)).ok).toBe(true);
});

const refused = (page: Page) => page.getByText('a web app that is not the signed one');
/** Whether the page came from the device, and not from the server. */
const reload = async (page: Page) => {
  const response = await page.reload();
  await expect(page.getByRole('heading').first()).toBeVisible();
  return response?.fromServiceWorker();
};

test('A28: after the first visit a changed or older web app is refused', async ({ browser }) => {
  const errors: string[] = [];
  const page = watch(await (await browser.newContext()).newPage(), errors);
  await page.goto(origin);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  expect(await reload(page)).toBe(true);
  await expect(refused(page)).toBeHidden();

  const index = join(release, 'web/index.html');
  const honest = readFileSync(index, 'utf8');
  const honestList = readFileSync(listFile, 'utf8');
  const evil = honest.replace('<title>', '<title>Evil ');

  // The page is changed, the list is not.
  writeFileSync(index, evil);
  expect(await reload(page)).toBe(true);
  await expect(refused(page)).toBeVisible();
  await expect(page).not.toHaveTitle(/Evil/);

  // The changed page comes as a newer release: unsigned, signed by another key, with a false list.
  for (const lie of [
    () => {
      offer('9.0.0', null);
    },
    () => {
      offer('9.0.0', newReleaseSeed());
    },
    () => {
      writeFileSync(index, honest);
      offer('9.0.0');
      writeFileSync(index, evil);
    },
  ]) {
    lie();
    expect(await reload(page)).toBe(true);
    await expect(refused(page)).toBeVisible();
    await expect(page).not.toHaveTitle(/Evil/);
  }

  // An older release, and a second one with the same number, both really signed.
  for (const version of ['0.9.9', VERSION]) {
    offer(version);
    expect(await reload(page)).toBe(true);
    await expect(refused(page)).toBeVisible();
    await expect(page).not.toHaveTitle(/Evil/);
  }

  // The list is gone.
  writeFileSync(listFile, 'no list');
  await reload(page);
  await expect(refused(page)).toBeVisible();

  // A new, signed release is taken over.
  writeFileSync(listFile, honestList);
  writeFileSync(index, honest.replace('<title>', '<title>New '));
  offer('9.0.0');
  await reload(page);
  await expect(refused(page)).toBeHidden();
  await expect
    .poll(async () => {
      await reload(page);
      return page.title();
    })
    .toMatch(/^New/);

  // The page keeps its protection even if the server stops sending it.
  const policy = await page.evaluate(async () =>
    (await fetch('/index.html')).headers.get('content-security-policy'),
  );
  expect(policy).toContain("default-src 'none'");
  expect(errors).toEqual([]);

  // Without a server, the device still opens the signed app.
  await stop();
  expect(await reload(page)).toBe(true);
});
