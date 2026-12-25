import type { EntryView } from '@besalock/client';
import { loginFor, loginsFor } from './rules.ts';

/** What a person typed to log in or sign up. No password: the first of two steps. */
export interface Attempt {
  username: string;
  password: string;
}
const isText = (value: unknown, longest: number): value is string =>
  typeof value === 'string' && value.length <= longest;

export function attemptIn(message: unknown): Attempt | null {
  if (typeof message !== 'object' || message === null || !('attempt' in message)) return null;
  const { attempt } = message;
  if (typeof attempt !== 'object' || attempt === null) return null;
  const { username, password } = attempt as Partial<Record<string, unknown>>;
  if (!isText(username, 1000) || !isText(password, 1000)) return null;
  return username === '' && password === '' ? null : { username, password };
}

export interface SecretField {
  value: string;
  kind: 'plain' | 'new' | 'repeat';
}
/** Which password counts when there are several: the new one, and only if the repeat fits. */
export function choosePassword(fields: readonly SecretField[]): string | undefined {
  const values = (kind: SecretField['kind']) => [
    ...new Set(fields.filter((f) => f.kind === kind).map((f) => f.value)),
  ];
  const [fresh, repeated, plain] = [values('new'), values('repeat'), values('plain')];
  if (fresh.length > 1 || repeated.length > 1) return undefined;
  const [again] = repeated;
  if (again !== undefined)
    return fields.filter((field) => field.value === again).length > 1 ? again : undefined;
  if (fresh.length === 1) return fresh[0];
  if (plain.length === 1) return plain[0];
  // Nothing is marked: old, new and repeat. The one written twice is the new one.
  const twice = plain.filter((v) => fields.filter((field) => field.value === v).length > 1);
  return twice.length === 1 ? twice[0] : undefined;
}

export type Verdict = { kind: 'saved' } | { kind: 'new' } | { kind: 'update'; entryId: string };

/** Compares with what is saved for exactly this host. */
export function judge(attempt: Attempt, origin: string, entries: EntryView[]): Verdict {
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const logins = loginsFor(entries, origin).map((entry) => ({
    entry,
    login: loginFor(entry, origin) ?? { username: '', password: '' },
  }));
  const unknown = attempt.username === '';
  const fitting = logins.filter(({ login }) => unknown || same(login.username, attempt.username));
  if (fitting.some(({ login }) => login.password === attempt.password)) return { kind: 'saved' };
  const changeable = fitting.filter(({ entry }) => entry.editable);
  const [first] = changeable;
  // Without a name there is only a guess, and only when nothing else can be meant.
  if (first === undefined || (unknown && changeable.length > 1)) return { kind: 'new' };
  return { kind: 'update', entryId: first.entry.id };
}

export const KEEP_FOR = 5 * 60_000;
const QUIET_FOR = 10 * 60_000;
const MOST = 5;

/** When the question opened by itself, or was answered with "Not now". */
export interface Asked {
  host: string;
  at: number;
  how: 'opened' | 'locked' | 'later';
}
export const stillCounts = (asked: Asked, now: number): boolean =>
  asked.how === 'locked' || now - asked.at < QUIET_FOR;

/** May the question open by itself? If not, only the number on the icon in the toolbar tells. */
export function mayOpen(asked: Asked[], host: string, locked: boolean, now: number): boolean {
  const recent = asked.filter(({ at }) => now - at < QUIET_FOR);
  if (recent.filter(({ how }) => how !== 'later').length >= MOST) return false;
  if (recent.some((one) => one.host === host && one.how === 'later')) return false;
  // While locked nobody knows whether the login is saved already. Asking once is enough.
  return !(locked && asked.some((one) => one.host === host && one.how === 'locked'));
}

/** The popup asks about the question for the website in front. */
export type OfferRequest =
  | { page: 'offer'; look?: string; later?: string; never?: string }
  | { page: 'save'; save: SaveChoice };
export interface SaveChoice {
  id: string;
  /** Null: a new login. */
  entryId: string | null;
  title: string;
  url: string;
  username: string;
  vaultId: string;
  groupId: string | null;
}
export interface Offer {
  id: string;
  origin: string;
  host: string;
  username: string;
  locked: boolean;
  /** The login whose password seems to have changed. */
  entryId: string | null;
}
export function isOfferRequest(message: unknown): message is OfferRequest {
  if (typeof message !== 'object' || message === null || !('page' in message)) return false;
  const values = message as Partial<Record<string, unknown>>;
  if (message.page === 'offer')
    return ['look', 'later', 'never'].every(
      (key) => values[key] === undefined || isText(values[key], 100),
    );
  if (message.page !== 'save') return false;
  const { save } = values;
  if (typeof save !== 'object' || save === null) return false;
  const choice = save as Partial<Record<string, unknown>>;
  return (
    ['id', 'vaultId'].every((key) => isText(choice[key], 100)) &&
    ['entryId', 'groupId'].every((key) => choice[key] === null || isText(choice[key], 100)) &&
    ['title', 'username'].every((key) => isText(choice[key], 1000)) &&
    isText(choice['url'], 4000)
  );
}
