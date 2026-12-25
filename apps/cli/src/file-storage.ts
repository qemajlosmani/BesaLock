import { mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import type { DeviceStorage } from '@besalock/client';

/** Folder of this user only, as the system expects it. */
export function defaultFile(env: NodeJS.ProcessEnv, platform: string): string {
  const own = env['BESALOCK_FILE'];
  if (own) return own;
  const base =
    platform === 'win32'
      ? (env['LOCALAPPDATA'] ?? join(homedir(), 'AppData', 'Local'))
      : (env['XDG_DATA_HOME'] ?? join(homedir(), '.local', 'share'));
  return join(base, 'BesaLock', 'device.json');
}

const missing = (error: unknown) =>
  error instanceof Error && 'code' in error && error.code === 'ENOENT';

export class FileStorage implements DeviceStorage {
  readonly #file: string;
  constructor(file: string) {
    this.#file = file;
  }
  async read(): Promise<string | null> {
    try {
      return await readFile(this.#file, 'utf8');
    } catch (error) {
      if (missing(error)) return null;
      throw error;
    }
  }
  /** Written beside the old file and then swapped, so that a crash never leaves half a file. */
  async write(text: string): Promise<void> {
    await mkdir(dirname(this.#file), { recursive: true, mode: 0o700 });
    const next = `${this.#file}.${process.pid}.tmp`;
    const handle = await open(next, 'w', 0o600);
    try {
      await handle.writeFile(text);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(next, this.#file);
  }
  async clear(): Promise<void> {
    await rm(this.#file, { force: true });
  }
}
