import { Injectable, signal } from '@angular/core';

/** What fits beside each other. The style sheets change at the same width. */
@Injectable({ providedIn: 'root' })
export class Layout {
  /** On a narrow screen only one area is visible: the vaults, the list or the entry. */
  readonly overview = signal(false);
  readonly narrow = signal(false);

  constructor() {
    // The test environment has no screen.
    const query = globalThis.matchMedia?.('(max-width: 60rem)');
    if (query === undefined) return;
    this.narrow.set(query.matches);
    query.addEventListener('change', ({ matches }) => {
      this.narrow.set(matches);
    });
  }
}
