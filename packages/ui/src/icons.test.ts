import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test } from 'vitest';
import { PATHS } from './icon-paths.ts';

const ROOT = resolve(import.meta.dirname, '../../..');
const nodesOf = (style: 'filled' | 'outline') =>
  JSON.parse(
    readFileSync(
      join(ROOT, `packages/ui/node_modules/@tabler/icons/tabler-nodes-${style}.json`),
      'utf8',
    ),
  ) as Nodes;
type Nodes = Record<string, [string, Record<string, string>][]>;
const drawings = (nodes: Nodes) =>
  new Map(
    Object.entries(nodes).map(([name, parts]) => [parts.map(([, { d }]) => d).join(' '), name]),
  );
const OUTLINE = drawings(nodesOf('outline'));
const FILLED = drawings(nodesOf('filled'));

test('every icon is one of Tabler, in the outline style', () => {
  for (const [name, path] of Object.entries(PATHS))
    if (name === 'starred') expect(FILLED.get(path)).toBe('star');
    else expect(OUTLINE.has(path), name).toBe(true);
});

/** Our own sources of everything a person can see. */
const sources = ['apps/web', 'apps/extension', 'packages/ui'].flatMap((folder) =>
  readdirSync(join(ROOT, folder), { recursive: true, encoding: 'utf8' })
    .map((file) => `${folder}/${file.replaceAll('\\', '/')}`)
    .filter((file) => !/\/(node_modules|dist|\.angular|out-tsc)\//.test(file))
    .filter((file) => /\.(ts|html|css|scss|svg)$/.test(file) && !/\.(test|spec)\.ts$/.test(file)),
);
const read = (file: string) => readFileSync(join(ROOT, file), 'utf8');

test('nothing else is drawn: no other picture, shape or character stands for an icon', () => {
  expect(sources.length).toBeGreaterThan(50);
  const DRAWS =
    /<svg|createElementNS|data:image|clip-path|<img|background-image: url|mask(-image)?: url/;
  expect(sources.filter((file) => DRAWS.test(read(file))).sort()).toEqual([
    // The logo, for the icon inside other websites.
    'apps/extension/frame/logo.svg',
    // The logo, for the browser tab.
    'apps/web/public/favicon.svg',
    // The picture beside the sign-in.
    'apps/web/src/entrance.ts',
    // The logo, until the app has started.
    'apps/web/src/index.html',
    // The marks of checkbox, dropdown and error, from src/icons.
    'packages/ui/src/controls.css',
    'packages/ui/src/dropdown.css',
    'packages/ui/src/icon.ts',
    'packages/ui/src/icons/alert-circle.svg',
    'packages/ui/src/icons/check.svg',
    'packages/ui/src/icons/chevron-down.svg',
    // The logo.
    'packages/ui/src/logo.ts',
  ]);
  for (const name of ['alert-circle', 'check', 'chevron-down']) {
    const path = / d="([^"]+)"/.exec(read(`packages/ui/src/icons/${name}.svg`))?.[1] ?? '';
    expect(OUTLINE.get(path)).toBe(name);
  }
  // Arrows, crosses, ticks, triangles, stars and pictures from the font.
  const SYMBOLS =
    /[\u2190-\u21ff\u2300-\u23ff\u25a0-\u27bf\u2900-\u29ff\u2b00-\u2bff\u{1f000}-\u{1faff}\u00d7\u2039\u203a]/u;
  expect(sources.filter((file) => SYMBOLS.test(read(file)))).toEqual([]);
});

test('the logo is the same everywhere, and its files hold nothing but the drawing', () => {
  const parts = (file: string) =>
    [...read(file).matchAll(/ (?:d|fill)="([^"]+)"/g)].map(([, value]) => value);
  const files = ['apps/web/public/favicon.svg', 'apps/extension/frame/logo.svg', 'docs/logo.svg'];
  for (const file of files) {
    expect(parts(file)).toEqual(parts('packages/ui/src/logo.ts'));
    expect(read(file)).not.toMatch(/<script|<style|<!|href|url\(|\son\w+=/i);
  }
});
