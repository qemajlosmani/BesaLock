import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { VERSION } from '@besalock/core';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import type { Context as Request } from 'hono';
import { createApp } from './app.ts';
import {
  backupIsDue,
  BackupProblem,
  backupTo,
  listBackups,
  restore,
  rotateBackups,
  whyFailed,
} from './backup.ts';
import { hasCompany, newServerCode } from './company/service.ts';
import { Context } from './context.ts';
import { Database } from './db/database.ts';
import { readSettings, type Settings } from './settings.ts';

const HELP = `BesaLock server ${VERSION}

  server                     start
  server backup [file]       write one more backup, also while BesaLock is running
  server backups             list the automatic backups
  server restore <file>      go back to a backup; the present data is kept beside it
  server new-company         setup code for one more company`;

function open({ database }: Settings): Database {
  // Where the system knows such rights, nobody else on this computer may look inside.
  mkdirSync(dirname(database), { recursive: true, mode: 0o700 });
  return new Database(database);
}

/** Tells release/build.ts that this folder is in use. Without a right to write, nobody builds here. */
function markFolder(): void {
  const folder = dirname(process.argv[1] ?? '');
  if (!existsSync(join(folder, 'web/release.json'))) return;
  try {
    writeFileSync(join(folder, `.running-${process.pid}`), '');
  } catch {
    // Read-only, as in the container.
  }
}

function start(settings: Settings): void {
  const { hostname, port, origin, trustProxy, web, backups: folder } = settings;
  const db = open(settings);
  const context = new Context(db, { origin, trustProxy });
  const app = createApp(context);
  if (web !== null) {
    const onFound = (path: string, c: Request) => {
      // Names with a hash never change their content, everything else is asked for each time.
      const lasting = /-[A-Za-z0-9_-]{8}\.(js|css|woff2)$/.test(path);
      c.header('Cache-Control', lasting ? 'public, max-age=31536000, immutable' : 'no-cache');
    };
    app.use('*', serveStatic({ root: web, onFound }));
    // Every other address belongs to a page inside the web app, except for missing files.
    app.get('*', async (c, next) => {
      if (c.req.path.startsWith('/v1/') || extname(c.req.path) !== '') return next();
      return serveStatic({ root: web, path: 'index.html', onFound })(c, next);
    });
  }
  const server = serve({ fetch: app.fetch, hostname, port }, () => {
    markFolder();
    console.log(`BesaLock ${VERSION} is running: ${origin}`);
    console.log(`Data:    ${resolve(settings.database)}`);
    console.log(`Backups: ${folder === null ? 'off' : resolve(folder)}`);
    if (!hasCompany(context)) console.log(`Setup code: ${newServerCode(context)}`);
    if (folder !== null) keepBackups(db, folder);
  });
  server.on('error', (error: NodeJS.ErrnoException) => {
    console.error(
      error.code === 'EADDRINUSE'
        ? `Port ${port} is taken. BesaLock may be running already: look at ${origin}, or for another window that runs it.`
        : `BesaLock could not start: ${error.message}`,
    );
    db.close();
    process.exit(1);
  });
}

/** Looks every hour, because a laptop that sleeps loses its timers. */
function keepBackups(db: Database, folder: string): void {
  const look = async () => {
    try {
      if (!backupIsDue(folder, Date.now())) return;
      console.log(`Backup written: ${await rotateBackups(db, folder, Date.now())}`);
    } catch (error) {
      console.error(
        `\nTHE BACKUP FAILED. ${whyFailed(error, folder)} BesaLock keeps running and tries again in an hour.\n`,
      );
    }
  };
  void look();
  setInterval(() => void look(), 60 * 60_000);
}

async function run([command, file, ...more]: string[]): Promise<void> {
  const settings = readSettings(process.env, process.argv[1] ?? '');
  const usage = () => {
    console.error(HELP);
    process.exitCode = 2;
  };
  if (more.length > 0) usage();
  else if (command === undefined) start(settings);
  else if (command === 'backup') {
    const db = open(settings);
    try {
      if (file !== undefined) await backupTo(db, file);
      else if (settings.backups !== null) {
        // Never pushes out an older one.
        const name = await rotateBackups(db, settings.backups, Date.now(), Infinity);
        console.log(resolve(settings.backups, name));
      } else throw new BackupProblem('Name a file for the backup.');
      console.log('Backup written and checked.');
    } catch (error) {
      throw new BackupProblem(
        `The backup failed. ${whyFailed(error, file ?? settings.backups ?? '')}`,
      );
    } finally {
      db.close();
    }
  } else if (command === 'backups' && file === undefined) {
    for (const name of listBackups(settings.backups ?? ''))
      console.log(resolve(settings.backups ?? '', name));
  } else if (command === 'restore' && file !== undefined) {
    const aside = restore(settings.database, file, Date.now());
    console.log('The backup is in place. Start BesaLock again.');
    if (aside !== null) console.log(`The data from before is kept in ${resolve(aside)}`);
  } else if (command === 'new-company' && file === undefined) {
    const db = open(settings);
    const { origin, trustProxy } = settings;
    const code = newServerCode(new Context(db, { origin, trustProxy }));
    console.log(`Setup code for one more company: ${code}`);
    db.close();
  } else usage();
}

try {
  await run(process.argv.slice(2));
} catch (error) {
  // One line that helps, instead of a stack trace.
  console.error(error instanceof Error ? error.message : 'BesaLock could not start.');
  process.exitCode = 1;
}
