import { DOCUMENT, effect, inject, Injectable, signal } from '@angular/core';
import { de, en, type MessageKey } from './messages.ts';

export type Locale = 'de' | 'en';
const STORAGE_KEY = 'besalock.locale';
const TEXTS: Record<Locale, Record<MessageKey, string>> = { de, en };

/** Texts in the chosen language. Switching works without reloading. */
@Injectable({ providedIn: 'root' })
export class I18n {
  readonly #document = inject(DOCUMENT);
  readonly locale = signal<Locale>(startLocale());

  constructor() {
    effect(() => {
      this.#document.documentElement.lang = this.locale();
    });
  }

  choose(locale: Locale): void {
    this.locale.set(locale);
    localStorage.setItem(STORAGE_KEY, locale);
  }

  readonly t = (key: MessageKey, values: Record<string, string | number> = {}): string =>
    TEXTS[this.locale()][key].replace(/\{(\w+)\}/g, (_, name: string) =>
      String(values[name] ?? ''),
    );

  /** Text for a key that is put together at run time, such as `activity.` plus a server code. */
  lookup(key: string, fallback: MessageKey): string {
    return Object.hasOwn(en, key) ? this.t(key as MessageKey) : this.t(fallback);
  }

  number(value: number): string {
    return new Intl.NumberFormat(this.locale()).format(value);
  }
  date(time: number): string {
    return new Intl.DateTimeFormat(this.locale(), {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(time);
  }
}

function startLocale(): Locale {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved === 'de' || saved === 'en') return saved;
  return navigator.language.startsWith('de') ? 'de' : 'en';
}
