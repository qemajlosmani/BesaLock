import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test } from 'vitest';
import { de, en } from '../messages.ts';
import { linesOf, namesIn, parseHelp } from './parse.ts';
import { HELP, TOPICS } from './topics.ts';

const ROOT = resolve(import.meta.dirname, '../../../..');
/** Everything a person can click, without the texts themselves and without the help. */
const interfaceSource = [
  'apps/web/src',
  'apps/extension/popup/src',
  'apps/extension/src',
  'packages/ui/src',
]
  .flatMap((folder) =>
    readdirSync(join(ROOT, folder), { recursive: true, encoding: 'utf8' }).map(
      (file) => `${folder}/${file.replaceAll('\\', '/')}`,
    ),
  )
  .filter(
    (file) => file.endsWith('.ts') && !/\.(test|spec)\.ts$|\/messages\.ts$|\/help\//.test(file),
  )
  .map((file) => readFileSync(join(ROOT, file), 'utf8'))
  .join('\n');
/** `vault.role.${role}` and the like: the key is put together from its first words. */
const PUT_TOGETHER = [...interfaceSource.matchAll(/`([a-z.-]+\.)\$\{/g)].map(
  ([, start]) => start ?? '',
);
const isShown = (key: string) =>
  interfaceSource.includes(`'${key}'`) || PUT_TOGETHER.some((start) => key.startsWith(start));

const topics = TOPICS.map(({ id }) => id);

test('the help names only buttons and pages that exist and are shown', () => {
  for (const [language, texts] of Object.entries(HELP))
    for (const id of topics)
      for (const key of namesIn(texts[id])) {
        const place = `${language}, ${id}: ${key}`;
        expect(Object.hasOwn(en, key), place).toBe(true);
        if (key.startsWith('help.')) expect(topics as string[], place).toContain(key.slice(5));
        else expect(isShown(key), place).toBe(true);
        // A name with a gap, such as "Delete {name}", would be read without its middle.
        expect(en[key as keyof typeof en], place).not.toContain('{');
      }
});

test('both languages say the same: the same blocks with the same names and commands', () => {
  for (const id of topics) {
    const shape = (text: string) =>
      parseHelp(text, (key) => key).map((block) =>
        block.kind === 'commands'
          ? block
          : { kind: block.kind, lines: 'items' in block ? block.items.length : 1 },
      );
    expect(shape(HELP.de[id]), id).toEqual(shape(HELP.en[id]));
    expect(namesIn(HELP.de[id]).sort(), id).toEqual(namesIn(HELP.en[id]).sort());
  }
});

test('no sign of the notation is left in what a person reads', () => {
  const names = { de, en };
  for (const language of ['de', 'en'] as const)
    for (const id of topics)
      for (const line of linesOf(parseHelp(HELP[language][id], (key) => names[language][key])))
        expect(line, id).not.toMatch(/\[\[|\]\]|\||^(#|!|\$|-|\d\.) /);
});

test('the help does not hide that no expert has looked at BesaLock', () => {
  expect(HELP.en.privacy).toContain('No outside expert has reviewed');
  expect(HELP.de.privacy).toContain('keine Fachperson von außen');
  expect(HELP.en.start).toContain('keep real passwords out');
  expect(HELP.de.start).toContain('keine echten Passwörter');
});

test('every command in the help exists', () => {
  const start = readFileSync(join(ROOT, 'besalock.ts'), 'utf8');
  const commands = topics.flatMap((id) =>
    parseHelp(HELP.en[id], (key) => key).flatMap((b) => (b.kind === 'commands' ? b.lines : [])),
  );
  expect(commands.length).toBeGreaterThan(10);
  for (const command of commands) {
    const [, word] = /^node besalock\.ts ?(\w*)/.exec(command) ?? [];
    // Its head lists every command it knows.
    if (word) expect(start, command).toContain(` *   node besalock.ts ${word} `);
    const file = /(?:node |-f )((?:release|deploy)\/\S+)/.exec(command)?.[1];
    if (file) expect(readFileSync(join(ROOT, file), 'utf8')).not.toBe('');
  }
});
