import { hostOf, type ClientState, type EntryView } from '@besalock/client';

const LOCAL = ['localhost', '127.0.0.1', '[::1]'];

/** Host of a page that may be filled. Plain http only on this computer. */
export function fillableHost(origin: string): string | null {
  const url = URL.parse(origin);
  if (url === null) return null;
  const safe =
    url.protocol === 'https:' || (url.protocol === 'http:' && LOCAL.includes(url.hostname));
  return safe ? url.host : null;
}

/**
 * The login an entry may give to a page, or null. The origin has to come from the browser. The
 * host must be exactly the saved one: no subdomains, no other port, no look-alikes.
 */
export function loginFor(
  entry: EntryView | undefined,
  origin: string,
): { username: string; password: string } | null {
  const host = fillableHost(origin);
  if (host === null || entry?.content.type !== 'login') return null;
  if (!entry.content.urls.some((url) => hostOf(url) === host)) return null;
  const value = (id: string) => entry.content.fields.find((f) => f.id === id)?.value ?? '';
  return { username: value('username'), password: value('password') };
}

export const loginsFor = (entries: EntryView[], origin: string): EntryView[] =>
  entries.filter((entry) => loginFor(entry, origin) !== null);

/** Logins whose username the page shows come first. It is only an order: the person chooses. */
export function shownFirst<T extends { username: string }>(logins: T[], pageText: string): T[] {
  const words = new Set(pageText.toLowerCase().split(/[\s,;:()<>"'|]+/));
  const isShown = ({ username }: T) => username !== '' && words.has(username.toLowerCase());
  return [...logins.filter(isShown), ...logins.filter((login) => !isShown(login))];
}

/** All that a page can learn before a click, and only about its own host. */
export type IconState = 'off' | 'locked' | 'match';
export function iconState(
  { status, entries }: Pick<ClientState, 'status' | 'entries'>,
  origin: string,
  hostsWithout: string[],
): IconState {
  const host = fillableHost(origin);
  if (host === null || hostsWithout.includes(host)) return 'off';
  if (status === 'locked') return 'locked';
  return status === 'unlocked' && loginsFor(entries, origin).length > 0 ? 'match' : 'off';
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/** From the frame with the icon or the list. The token says which frame it is. */
export interface FrameRequest {
  frame: 'look' | 'list' | 'use' | 'close';
  token: string;
  entryId?: string;
}
export const isFrameRequest = (message: unknown): message is FrameRequest =>
  isObject(message) &&
  ['look', 'list', 'use', 'close'].includes(message['frame'] as string) &&
  typeof message['token'] === 'string' &&
  ['string', 'undefined'].includes(typeof message['entryId']);

export type PageRequest =
  | { page: 'host' }
  | { page: 'read' }
  | { page: 'fill'; entryId: string }
  | { page: 'icons'; on?: boolean; here?: boolean; askAgain?: string };
export function isPageRequest(message: unknown): message is PageRequest {
  if (typeof message !== 'object' || message === null || !('page' in message)) return false;
  if (message.page === 'fill') return 'entryId' in message && typeof message.entryId === 'string';
  if (message.page === 'icons') {
    const { on, here, askAgain } = message as Partial<Record<string, unknown>>;
    if (!['string', 'undefined'].includes(typeof askAgain)) return false;
    return [on, here].every((value) => ['boolean', 'undefined'].includes(typeof value));
  }
  return message.page === 'host' || message.page === 'read';
}
