import { signal } from '@angular/core';
import { IS_RELEASE, RELEASE_KEY } from '@besalock/client';

/** True when the server offered files that were not signed, changed or from an older release. */
export const releaseRefused = signal(false);

/**
 * With a release key the web app comes from this device from the second start on, and only with a
 * signature. Without one the worker only shows a page when the server does not answer.
 */
export function guardRelease(): void {
  if (!IS_RELEASE || !('serviceWorker' in navigator)) return;
  const workers = navigator.serviceWorker;
  workers.addEventListener('message', ({ data }: MessageEvent<unknown>) => {
    if (typeof data === 'object' && data !== null && 'release' in data)
      releaseRefused.set(data.release === 'refused');
  });
  workers.startMessages();
  // A page that was not delivered by the worker is not checked, so there is nothing to ask.
  if (RELEASE_KEY !== '') workers.controller?.postMessage('check');
  workers.register('/sw.js', { updateViaCache: 'none' }).catch(() => {
    // Without the worker the app runs as it does everywhere else.
  });
}
