import { DestroyRef, DOCUMENT, inject, Injectable } from '@angular/core';
import { Preferences } from './preferences.ts';
import { Store } from './store.ts';

/** Locks after a time without input. Compares clock times, so a sleeping laptop locks too. */
@Injectable({ providedIn: 'root' })
export class AutoLock {
  readonly #store = inject(Store);
  readonly #preferences = inject(Preferences);
  #last = Date.now();

  constructor() {
    const document = inject(DOCUMENT);
    const touch = () => {
      if (!this.#lockIfIdle()) this.#last = Date.now();
    };
    const events = ['pointerdown', 'keydown', 'wheel', 'visibilitychange'];
    for (const event of events) document.addEventListener(event, touch, { passive: true });
    const timer = setInterval(() => this.#lockIfIdle(), 5000);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(timer);
      for (const event of events) document.removeEventListener(event, touch);
    });
  }

  #lockIfIdle(): boolean {
    if (this.#store.status() !== 'unlocked') return false;
    if (Date.now() - this.#last < this.#preferences.lockAfter() * 60_000) return false;
    void this.#store.client.lock();
    return true;
  }
}
