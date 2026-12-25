import js from '@eslint/js';
import angular from 'angular-eslint';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

/**
 * Which workspace packages a folder may NOT import. Mirrors the table in README.md.
 * @param {string[]} files
 * @param {string[]} packages
 * @param {string[]} extra
 */
const forbid = (files, packages, extra = []) => ({
  files,
  rules: {
    'no-restricted-imports': [
      'error',
      {
        patterns: [
          {
            group: [...packages.flatMap((p) => [`@besalock/${p}`, `@besalock/${p}/*`]), ...extra],
            message: 'This import breaks the dependency direction, see README.md.',
          },
          { regex: '^(\\.\\./)+(packages|apps)/', message: 'Import packages by name.' },
        ],
      },
    ],
  },
});
const apps = ['server', 'web', 'extension', 'cli'];
const noble = ['@noble/*', '@noble/*/**'];

export default defineConfig([
  globalIgnores(['**/dist/', '**/.angular/', '**/node_modules/']),
  js.configs.recommended,
  tseslint.configs.strict,
  {
    files: ['**/*.ts'],
    rules: { '@typescript-eslint/no-explicit-any': 'error', 'no-console': 'error' },
  },
  {
    // fc.assert returns a promise. Without await a failing property would count as passed.
    files: ['**/*.test.ts', '**/*.spec.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector:
            ":not(AwaitExpression, ReturnStatement) > CallExpression[callee.object.name='fc'][callee.property.name='assert']",
          message: 'Write "await fc.assert(...)", otherwise a failure goes unnoticed.',
        },
      ],
    },
  },
  forbid(['packages/crypto/**/*.ts'], [...apps, 'core', 'client', 'ui']),
  forbid(['packages/core/**/*.ts'], [...apps, 'client', 'ui'], noble),
  forbid(['packages/client/**/*.ts'], [...apps, 'ui'], noble),
  forbid(['packages/ui/**/*.ts'], [...apps, 'client', 'crypto'], noble),
  forbid(['apps/server/**/*.ts'], ['web', 'extension', 'cli', 'client', 'ui'], noble),
  forbid(['apps/cli/**/*.ts'], ['server', 'web', 'extension', 'core', 'crypto', 'ui'], noble),
  forbid(['apps/web/**/*.ts'], ['server', 'extension', 'cli', 'core', 'crypto'], noble),
  forbid(['apps/extension/src/**/*.ts'], ['server', 'web', 'cli', 'core', 'crypto', 'ui'], noble),
  forbid(['apps/extension/popup/**/*.ts'], ['server', 'web', 'cli', 'core', 'crypto'], noble),
  {
    files: ['apps/web/**/*.ts', 'apps/extension/popup/**/*.ts', 'packages/ui/**/*.ts'],
    extends: [angular.configs.tsRecommended],
    processor: angular.processInlineTemplates,
    // Angular components without members are normal.
    rules: { '@typescript-eslint/no-extraneous-class': 'off' },
  },
  {
    files: ['**/*.html'],
    extends: [angular.configs.templateRecommended, angular.configs.templateAccessibility],
    // One look for all controls, see packages/ui/src/controls.css and dropdown.ts.
    rules: {
      'no-restricted-syntax': [
        'error',
        { selector: "Element[name='select']", message: 'Use <bl-dropdown>.' },
        {
          selector:
            "Element[name=/^(input|textarea)$/]:not(:has(> TextAttribute[name='class'][value=/(^| )(input|check|range)( |$)/]))",
          message: 'Give the field the class "input", "check" or "range".',
        },
        {
          selector: "BoundAttribute[name='title'], TextAttribute[name='title']",
          message: 'Use [blTip] for a hint, so that all look alike.',
        },
      ],
    },
  },
  {
    files: ['apps/cli/**/*.ts', 'apps/server/src/main.ts', 'besalock.ts', 'release/*.ts'],
    rules: { 'no-console': 'off' },
  },
]);
