import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');

/** Starts the built server with the built web app and an empty database. */
export async function startServer(port: number, web?: string) {
  const folder = mkdtempSync(join(tmpdir(), 'besalock-e2e-'));
  const child = spawn(process.execPath, [join(root, 'apps/server/dist/server.js')], {
    cwd: join(root, 'apps/server'),
    env: {
      ...process.env,
      BESALOCK_PORT: String(port),
      BESALOCK_DATABASE: join(folder, 'test.db'),
      // Another build can be tested while the app itself is in use.
      BESALOCK_WEB: web ?? process.env['BESALOCK_TEST_WEB'] ?? join(root, 'apps/web/dist/browser'),
    },
  });
  const code = await new Promise<string>((done, failed) => {
    let output = '';
    const read = (data: Buffer) => {
      output += data.toString();
      const found = /Setup code: (\S+)/.exec(output)?.[1];
      if (found !== undefined) done(found);
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.on('exit', () => {
      failed(new Error(output));
    });
  });
  return {
    code,
    origin: `http://localhost:${port}`,
    async stop() {
      const gone = new Promise((done) => child.once('exit', done));
      child.kill();
      await gone;
      rmSync(folder, { recursive: true, force: true });
    },
  };
}
export const PASSPHRASE = 'gravel-Tulip-93-anchor-mist';
