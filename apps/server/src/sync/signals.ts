/** Tells open connections of a company that something changed. Carries no content. */
export class Signals {
  readonly #listeners = new Map<string, Set<() => void>>();
  listen(companyId: string, listener: () => void): () => void {
    const listeners = this.#listeners.get(companyId) ?? new Set();
    listeners.add(listener);
    this.#listeners.set(companyId, listeners);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) this.#listeners.delete(companyId);
    };
  }
  send(companyId: string): void {
    for (const listener of this.#listeners.get(companyId) ?? []) listener();
  }
}
