import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

/** The folder of the npm package a bundled file belongs to, or null for our own files. */
function packageOf(file: string): string | null {
  if (!file.includes('node_modules')) return null;
  let folder = dirname(resolve(file));
  for (;;) {
    const about = join(folder, 'package.json');
    // Some packages have inner package.json files without a name.
    if (existsSync(about) && 'name' in (JSON.parse(readFileSync(about, 'utf8')) as object))
      return folder;
    const above = dirname(folder);
    if (above === folder) throw new Error(`No package found for ${file}`);
    folder = above;
  }
}

/** Notices of all packages the bundled files came from. A package without one stops the build. */
export function noticesFor(files: Iterable<string>): Map<string, string> {
  const notices = new Map<string, string>();
  for (const folder of new Set([...files].map(packageOf))) {
    if (folder === null) continue;
    const about = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as {
      name: string;
      version: string;
      license?: string;
    };
    const texts = readdirSync(folder).filter((name) => /^(licen[cs]e|notice|copying)/i.test(name));
    if (texts.length === 0 && about.license === undefined)
      throw new Error(`${about.name} has no licence`);
    const text = texts.map((name) => readFileSync(join(folder, name), 'utf8').trim()).join('\n\n');
    notices.set(
      `${about.name} ${about.version}`,
      text === '' ? `Licence: ${about.license ?? ''}` : text,
    );
  }
  return notices;
}

const LINE = '-'.repeat(80);
export const licenceText = (notices: ReadonlyMap<string, string>): string =>
  `BesaLock contains software and fonts by others.\n\n${[...notices]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([name, text]) => `${LINE}\n${name}\n${LINE}\n${text.replace(/\r\n/g, '\n')}\n`)
    .join('\n')}`;
