import {
  compareVersions,
  fetchListed,
  fetchRelease,
  readRelease,
  RELEASE_KEY,
  RELEASE_PATH,
  WEB_POLICY,
  webFiles,
} from '@besalock/client';

/**
 * Delivers the web app from this device, and only files from a list signed with the release key.
 * A server that changes a file, or goes back to an older release, is not believed any more after
 * the first visit. It could still replace this script itself, see docs/threat-model.md.
 */
const sw = globalThis as unknown as ServiceWorkerGlobalScope;
const PREFIX = 'release-';
const TYPES: Partial<Record<string, string>> = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  txt: 'text/plain; charset=utf-8',
  webmanifest: 'application/manifest+json',
  woff2: 'font/woff2',
};
const typeOf = (address: string) =>
  TYPES[address.split('.').at(-1) ?? ''] ?? 'application/octet-stream';

/** Never the headers of the server: they could take the protection away. */
const headersFor = (address: string) => ({
  'Content-Type': typeOf(address),
  'Content-Security-Policy': WEB_POLICY,
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
});

/** Without a release key there is nothing to check files with, so none are kept. */
const SIGNED = RELEASE_KEY !== '';

const NO_SERVER = {
  en: {
    title: 'BesaLock cannot reach its server',
    text: 'Your entries are safe. They are on the server, and this window needs it to start.',
    own: 'If BesaLock runs on this computer, start it in its folder and leave that window open:',
    other: 'Otherwise check your connection, or ask the person who runs the server.',
    again: 'Try again',
  },
  de: {
    title: 'BesaLock erreicht seinen Server nicht',
    text: 'Deine Einträge sind sicher. Sie liegen auf dem Server, und dieses Fenster braucht ihn zum Starten.',
    own: 'Läuft BesaLock auf diesem Computer, starte es in seinem Ordner und lass das Fenster dort offen:',
    other: 'Prüfe sonst deine Verbindung oder frag die Person, die den Server betreibt.',
    again: 'Noch einmal versuchen',
  },
};
/** Needs no other file, because none can be loaded now. */
function noServer(): Response {
  const language = sw.navigator.language.startsWith('de') ? 'de' : 'en';
  const { title, text, own, other, again } = NO_SERVER[language];
  const page = `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><title>BesaLock</title>
<meta name="viewport" content="width=device-width, initial-scale=1"><style>
:root{color-scheme:light dark}
body{margin:0;min-height:100dvh;display:grid;place-items:center;font:16px/1.5 system-ui,sans-serif;background:light-dark(#fff,#171c28);color:light-dark(#1f2937,#e5e7eb)}
main{max-width:32rem;padding:2rem}h1{font-size:1.5rem;line-height:1.3}
code{display:block;padding:.75rem 1rem;border:1px solid light-dark(#cbd5e1,#475569);border-radius:.5rem}
a{display:inline-block;margin-top:.5rem;padding:.6rem 1.2rem;border-radius:.5rem;background:#0277bd;color:#fff;font-weight:600;text-decoration:none}
a:focus-visible{outline:3px solid light-dark(#0277bd,#a9e2fc);outline-offset:2px}
</style></head><body><main><h1>${title}</h1><p>${text}</p><p>${own}</p><code>node besalock.ts</code><p>${other}</p><a href="">${again}</a></main></body></html>`;
  return new Response(page, { status: 503, headers: headersFor('/index.html') });
}

interface Installed {
  name: string;
  version: string;
  text: string;
  cache: Cache;
}
/** Complete releases, the newest first. The list is written last, so half a release has none. */
async function installed(): Promise<Installed[]> {
  const found: Installed[] = [];
  for (const name of await caches.keys()) {
    if (!name.startsWith(PREFIX)) continue;
    const cache = await caches.open(name);
    const text = await (await cache.match(RELEASE_PATH))?.text();
    const version = text === undefined ? undefined : readRelease(text, RELEASE_KEY)?.version;
    if (text !== undefined && version !== undefined) found.push({ name, version, text, cache });
  }
  return found.sort((a, b) => compareVersions(b.version, a.version));
}

type State = 'current' | 'refused' | 'unreachable';
let running: Promise<State> | null = null;
/** Takes a newer signed release completely or not at all. */
function update(): Promise<State> {
  running ??= look().finally(() => {
    running = null;
  });
  return running;
}
/** Notices a server that changes what new visitors get, while its list still looks right. */
async function stillHonest(text: string): Promise<State> {
  const release = readRelease(text, RELEASE_KEY);
  const files = release === undefined ? [] : webFiles(release);
  for (const wanted of ['/index.html', '/sw.js']) {
    const file = files.find(({ address }) => address === wanted);
    if (file === undefined) return 'refused';
    const body = await fetchListed(fetch, sw.location.origin, file);
    if (typeof body === 'string') return body === 'changed' ? 'refused' : 'unreachable';
  }
  return 'current';
}
async function look(): Promise<State> {
  const { origin } = sw.location;
  const known = await installed();
  const found = await fetchRelease(fetch, origin, RELEASE_KEY);
  if (found === 'unreachable') return 'unreachable';
  if (found === 'unsigned') return 'refused';
  const { text, release } = found;
  const [newest] = known;
  if (newest !== undefined) {
    if (newest.text === text) return stillHonest(text);
    if (compareVersions(release.version, newest.version) <= 0) return 'refused';
  }
  const name = PREFIX + release.version;
  await caches.delete(name);
  const cache = await caches.open(name);
  for (const file of webFiles(release)) {
    const body = await fetchListed(fetch, origin, file);
    if (typeof body === 'string') {
      await caches.delete(name);
      return body === 'changed' ? 'refused' : 'unreachable';
    }
    const headers = headersFor(file.address);
    await cache.put(file.address, new Response(body as Uint8Array<ArrayBuffer>, { headers }));
  }
  await cache.put(RELEASE_PATH, new Response(text));
  // Open pages may still need parts of the release before this one.
  for (const old of known.slice(1)) await caches.delete(old.name);
  return 'current';
}

async function deliver(address: string): Promise<Response> {
  let releases = await installed();
  // The browser has cleaned up. Start over, but still only with signed files.
  if (releases.length === 0 && (await update()) === 'current') releases = await installed();
  for (const { cache } of releases) {
    const file = await cache.match(address);
    if (file !== undefined) return file;
  }
  return releases.length === 0
    ? new Response('BesaLock cannot be checked right now. Nothing was opened.', { status: 503 })
    : new Response('Not part of this release.', { status: 404 });
}

sw.addEventListener('install', (event) => {
  if (!SIGNED) {
    event.waitUntil(sw.skipWaiting());
    return;
  }
  event.waitUntil(
    update().then(async (state) => {
      if (state !== 'current') throw new Error('No signed release');
      await sw.skipWaiting();
    }),
  );
});
sw.addEventListener('activate', (event) => {
  event.waitUntil(sw.clients.claim());
});
sw.addEventListener('fetch', (event) => {
  const { request } = event;
  const { origin, pathname } = new URL(request.url);
  if (origin !== sw.location.origin || pathname.startsWith('/v1/')) return;
  if (!SIGNED) {
    // Nothing is kept and nothing is checked. Only the browser's own error page is replaced.
    if (request.mode === 'navigate') event.respondWith(fetch(request).catch(noServer));
    return;
  }
  if (request.mode === 'navigate' && !/\.\w+$/.test(pathname))
    event.respondWith(deliver('/index.html'));
  else event.respondWith(deliver(pathname));
});
/** The page asks once after each start and shows a refusal. */
sw.addEventListener('message', (event) => {
  if (event.data !== 'check' || !SIGNED) return;
  event.waitUntil(
    update().then((state) => {
      event.source?.postMessage({ release: state });
    }),
  );
});
