import type { I18n } from './i18n.ts';

/** Who can see what is in a vault, in words. */
export function readersText(i18n: I18n, people: readonly string[] | undefined): string {
  if (people === undefined) return '';
  if (people.length < 2) return i18n.t('entry.readers.you');
  const names = people.slice(0, 3).join(', ');
  return people.length > 3
    ? i18n.t('entry.readers.more', { names, n: people.length - 3 })
    : i18n.t('entry.readers', { names });
}
