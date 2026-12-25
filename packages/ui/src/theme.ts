import { DOCUMENT, inject, Injectable, signal } from '@angular/core';

export type Theme = 'system' | 'light' | 'dark';
const STORAGE_KEY = 'besalock.theme';

/** Light, dark or like the system. The colours themselves are in theme.css. */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  readonly #root = inject(DOCUMENT).documentElement;
  readonly theme = signal<Theme>('system');

  constructor() {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') this.choose(saved);
  }

  choose(theme: Theme): void {
    this.theme.set(theme);
    localStorage.setItem(STORAGE_KEY, theme);
    if (theme === 'system') delete this.#root.dataset['theme'];
    else this.#root.dataset['theme'] = theme;
  }
}
