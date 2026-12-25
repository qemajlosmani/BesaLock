const WINDOW = 15 * 60_000;

/** Counts attempts per key within 15 minutes. Kept in memory: a restart forgets it. */
export class RateLimit {
  readonly #now: () => number;
  readonly #counts = new Map<string, { count: number; until: number }>();
  constructor(now: () => number) {
    this.#now = now;
  }
  /** Counts one attempt and says whether it is still within the limit. */
  allow(key: string, limit: number): boolean {
    const now = this.#now();
    if (this.#counts.size > 10_000)
      for (const [old, entry] of this.#counts) if (entry.until <= now) this.#counts.delete(old);
    let entry = this.#counts.get(key);
    if (entry === undefined || entry.until <= now) entry = { count: 0, until: now + WINDOW };
    entry.count++;
    this.#counts.set(key, entry);
    return entry.count <= limit;
  }
  forget(key: string): void {
    this.#counts.delete(key);
  }
}
