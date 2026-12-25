import type { Api } from './api.ts';

const FIRST_PAUSE = 2_000;
const LONGEST_PAUSE = 60_000;

/**
 * Waits for the server's signal that something changed. The signal carries no content: the
 * client always asks and checks for itself. Returns a function that ends the waiting.
 */
export function followChanges(api: Api, onChange: () => void): () => void {
  const stop = new AbortController();
  void follow(api, onChange, stop.signal);
  return () => {
    stop.abort();
  };
}

async function follow(api: Api, onChange: () => void, signal: AbortSignal): Promise<void> {
  let pause = FIRST_PAUSE;
  let lost = false;
  while (!signal.aborted) {
    try {
      const response = await api.request('GET', '/events', undefined, signal);
      if (response.status === 401) {
        onChange();
        return;
      }
      const reader = response.ok
        ? response.body?.pipeThrough(new TextDecoderStream()).getReader()
        : undefined;
      let text = '';
      while (reader !== undefined) {
        const { done, value } = await reader.read();
        if (done) break;
        pause = FIRST_PAUSE;
        // Whatever happened while the connection was gone has to be fetched now.
        if (lost) onChange();
        lost = false;
        text = (text + value).slice(-200);
        if (text.includes('event: changed')) {
          text = '';
          onChange();
        }
      }
    } catch {
      // Offline or stopped. Tried again below.
    }
    lost = true;
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, pause);
      signal.addEventListener('abort', () => {
        clearTimeout(timer);
        resolve(undefined);
      });
    });
    pause = Math.min(pause * 2, LONGEST_PAUSE);
  }
}
