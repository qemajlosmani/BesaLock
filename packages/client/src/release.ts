import { readRelease, type ReleaseList } from '@besalock/core';
import { bytesToHex, hash } from '@besalock/crypto';

const WEB = 'web/';
/** Where the server delivers the list. */
export const RELEASE_PATH = '/release.json';

/** Files of the web app by the address they are delivered at. */
export const webFiles = ({ files }: ReleaseList) =>
  files
    .filter(({ path }) => path.startsWith(WEB))
    .map(({ path, size, sha256 }) => ({ address: `/${path.slice(WEB.length)}`, size, sha256 }));

async function read(response: Response, most: number): Promise<Uint8Array | undefined> {
  const reader = response.body?.getReader();
  if (reader === undefined) return undefined;
  const parts: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > most) {
      await reader.cancel();
      return undefined;
    }
    parts.push(value);
  }
  const all = new Uint8Array(length);
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

/** `unreachable`, or the list in the server's words and as it was signed. */
export async function fetchRelease(
  request: typeof fetch,
  server: string,
  key: string,
): Promise<{ text: string; release: ReleaseList } | 'unreachable' | 'unsigned'> {
  try {
    const response = await request(server + RELEASE_PATH, { cache: 'no-store', redirect: 'error' });
    if (!response.ok) return response.status === 404 ? 'unsigned' : 'unreachable';
    const bytes = await read(response, 8 * 1024 * 1024);
    if (bytes === undefined) return 'unsigned';
    const text = new TextDecoder().decode(bytes);
    const release = readRelease(text, key);
    return release === undefined ? 'unsigned' : { text, release };
  } catch {
    return 'unreachable';
  }
}

/** The file if it is exactly the one from the list, `changed` if not. */
export async function fetchListed(
  request: typeof fetch,
  server: string,
  file: { address: string; size: number; sha256: string },
): Promise<Uint8Array | 'changed' | 'unreachable'> {
  try {
    const response = await request(server + file.address, { cache: 'no-store', redirect: 'error' });
    if (response.status >= 500) return 'unreachable';
    const bytes = response.ok ? await read(response, file.size) : undefined;
    if (bytes?.length !== file.size || bytesToHex(hash(bytes)) !== file.sha256) return 'changed';
    return bytes;
  } catch {
    return 'unreachable';
  }
}

export type WebAppCheck =
  | { result: 'unreachable' }
  | { result: 'unsigned' }
  | { result: 'fine'; version: string }
  | { result: 'changed'; version: string; changed: string[] };

/** Compares what a server delivers to a browser with the signed list. */
export async function checkWebApp(
  request: typeof fetch,
  server: string,
  key: string,
): Promise<WebAppCheck> {
  const found = await fetchRelease(request, server, key);
  if (typeof found === 'string') return { result: found };
  const files = webFiles(found.release);
  const start = files.find(({ address }) => address === '/index.html');
  // What a browser really asks for first. A server could answer this one differently.
  const asked = start === undefined ? files : [...files, { ...start, address: '/' }];
  const changed: string[] = start === undefined ? ['/index.html'] : [];
  for (const file of asked) {
    const answer = await fetchListed(request, server, file);
    if (answer === 'unreachable') return { result: 'unreachable' };
    if (answer === 'changed') changed.push(file.address);
  }
  const { version } = found.release;
  return changed.length === 0
    ? { result: 'fine', version }
    : { result: 'changed', version, changed };
}
