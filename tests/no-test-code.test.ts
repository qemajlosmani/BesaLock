import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test } from 'vitest';

const ROOT = resolve(import.meta.dirname, '..');
const sources = ['apps', 'packages', 'release']
  .flatMap((folder) =>
    readdirSync(join(ROOT, folder), { recursive: true, encoding: 'utf8' }).map(
      (file) => `${folder}/${file.replaceAll('\\', '/')}`,
    ),
  )
  .filter((file) => file.endsWith('.ts') && !/\/(node_modules|dist|\.angular)\//.test(file));
const isTest = (file: string) => /\/testing\/|\.(test|spec)\.ts$/.test(file);

test('made-up data and test helpers are used by tests only', () => {
  expect(sources.filter(isTest).length).toBeGreaterThan(10);
  const using = sources
    .filter((file) => !isTest(file))
    .filter((file) =>
      /from '[^']*(\/testing(\/|')|\.(test|spec)\.ts')|Muster GmbH|@example\.com/.test(
        readFileSync(join(ROOT, file), 'utf8'),
      ),
    );
  expect(using).toEqual([]);
});
