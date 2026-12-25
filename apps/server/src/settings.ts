import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { serverOrigin } from '@besalock/core';

export interface Settings {
  hostname: string;
  port: number;
  origin: string;
  trustProxy: boolean;
  database: string;
  /** Null: no automatic backups. */
  backups: string | null;
  /** Null: only the API, without the web app. */
  web: string | null;
}

/** Everything the operator can set, see "Settings" in README.md. */
export function readSettings(env: NodeJS.ProcessEnv, program: string): Settings {
  const setting = (name: string) => env[`BESALOCK_${name}`];
  const port = Number(setting('PORT') ?? 8787);
  if (!Number.isInteger(port) || port < 1 || port > 65_535)
    throw new Error('BESALOCK_PORT must be a number from 1 to 65535.');
  const origin = serverOrigin(setting('ORIGIN') ?? `http://localhost:${port}`);
  if (origin === undefined) throw new Error('BESALOCK_ORIGIN must be an https address.');
  // Outside the program, so that neither an update nor a cleaned folder touches it.
  const folder = setting('DATA') ?? join(homedir(), 'BesaLock');
  const database = setting('DATABASE') ?? join(folder, 'besalock.db');
  const backups = setting('BACKUPS') ?? join(dirname(database), 'backups');
  const delivered = join(dirname(program), 'web');
  return {
    // Local only by default. In production a reverse proxy adds TLS.
    hostname: setting('HOST') ?? '127.0.0.1',
    port,
    origin,
    trustProxy: setting('TRUST_PROXY') === '1',
    database,
    backups: backups === '' ? null : backups,
    web: setting('WEB') ?? (existsSync(delivered) ? delivered : null),
  };
}
