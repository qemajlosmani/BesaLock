import type { EntryField } from '@besalock/core';
import type { I18n } from './i18n.ts';
import { en } from './messages.ts';

/** Name of a field: the user's own label, or the translated name of a fixed field. */
export function fieldLabel(i18n: I18n, field: Pick<EntryField, 'id' | 'label'>): string {
  if (field.label !== undefined) return field.label;
  return Object.hasOwn(en, `field.${field.id}`)
    ? i18n.lookup(`field.${field.id}`, 'field.notes')
    : field.id;
}
