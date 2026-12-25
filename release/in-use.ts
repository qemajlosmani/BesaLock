import { closeSync, existsSync, openSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const LIBRARY = 'node_modules/better-sqlite3/prebuilds';

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // It exists, but belongs to somebody else.
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}
/** Windows refuses to open a library for writing while a program has it loaded. */
function isLoaded(folder: string): boolean {
  const libraries = join(folder, LIBRARY);
  if (!existsSync(libraries)) return false;
  return readdirSync(libraries).some((name) => {
    try {
      closeSync(openSync(join(libraries, name), 'r+'));
      return false;
    } catch (error) {
      return ['EBUSY', 'EPERM', 'ETXTBSY'].includes((error as NodeJS.ErrnoException).code ?? '');
    }
  });
}

/**
 * Why a release folder must not be touched: a server runs from it, on whatever port. A running
 * server leaves a file `.running-<process number>` in its folder, see apps/server/src/main.ts.
 * Versions before 1.1.0 did not, but their library gives them away on Windows. `<folder>.before`
 * is the same folder after a build that moved it aside too early.
 */
export function usedBy(folder: string): string | null {
  for (const place of [folder, `${folder}.before`]) {
    if (!existsSync(place)) continue;
    for (const name of readdirSync(place)) {
      const pid = /^\.running-(\d+)$/.exec(name)?.[1];
      if (pid !== undefined && isAlive(Number(pid)))
        return `process ${pid} (if that is not BesaLock, delete ${join(place, name)})`;
    }
    if (isLoaded(place)) return 'a running BesaLock';
  }
  return null;
}

/** Puts a finished folder in the place of another one. Nothing changes if that one is in use. */
export function replaceFolder(finished: string, target: string): void {
  const user = usedBy(target);
  if (user !== null) throw new Error(`${target} is in use by ${user}. Stop BesaLock first.`);
  const before = `${target}.before`;
  rmSync(before, { recursive: true, force: true });
  if (existsSync(target)) renameSync(target, before);
  renameSync(finished, target);
  rmSync(before, { recursive: true, force: true });
}
