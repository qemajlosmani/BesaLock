import { inject, Injectable, signal } from '@angular/core';
import { I18n } from './i18n.ts';

const CLEAR_AFTER = 30_000;

/** Copies a value and clears the clipboard later, where the browser allows it. */
@Injectable({ providedIn: 'root' })
export class Clipboard {
  readonly #i18n = inject(I18n);
  /** Shown in a live region, so that screen readers announce it. */
  readonly message = signal('');
  #clear: ReturnType<typeof setTimeout> | undefined;
  #hide: ReturnType<typeof setTimeout> | undefined;

  async copy(value: string): Promise<void> {
    await navigator.clipboard.writeText(value);
    this.message.set(this.#i18n.t('entry.copied'));
    clearTimeout(this.#clear);
    clearTimeout(this.#hide);
    this.#hide = setTimeout(() => {
      this.message.set('');
    }, 4000);
    this.#clear = setTimeout(() => {
      // Fails when the page is not in front. There is no way around that in a browser.
      void navigator.clipboard.writeText('').catch(() => undefined);
    }, CLEAR_AFTER);
  }
}
