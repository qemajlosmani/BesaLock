import { DOCUMENT, effect, inject, Injectable, signal } from '@angular/core';
import { I18n, ThemeService } from '@besalock/ui';

/** Not in the web standards yet: Chrome and Edge tell a page that it can be installed. */
interface InstallEvent extends Event {
  prompt(): Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
const offered = signal<InstallEvent | null>(null);

/** Called before the app starts, because the browser tells it only once. */
export function watchForInstall(): void {
  addEventListener('beforeinstallprompt', (event) => {
    // No question by itself. It waits in the settings until the person wants it.
    event.preventDefault();
    offered.set(event as InstallEvent);
  });
  addEventListener('appinstalled', () => {
    offered.set(null);
  });
}

const COLOURS = { light: '#ffffff', dark: '#171c28' } as const;

/** What belongs to the installed app: its description, the colour of its window, and the offer. */
@Injectable({ providedIn: 'root' })
export class Install {
  readonly #document = inject(DOCUMENT);
  readonly #i18n = inject(I18n);
  readonly #theme = inject(ThemeService);
  readonly offered = offered.asReadonly();

  constructor() {
    effect(() => {
      const file = this.#i18n.locale() === 'de' ? 'manifest-de' : 'manifest';
      this.#document
        .querySelector('link[rel=manifest]')
        ?.setAttribute('href', `${file}.webmanifest`);
    });
    effect(() => {
      const chosen = this.#theme.theme();
      for (const system of ['light', 'dark'] as const)
        this.#document
          .querySelector(`meta[name=theme-color][media*=${system}]`)
          ?.setAttribute('content', COLOURS[chosen === 'system' ? system : chosen]);
    });
  }
  async ask(): Promise<void> {
    const event = offered();
    // The browser allows one question for each offer.
    offered.set(null);
    await event?.prompt();
  }
}
