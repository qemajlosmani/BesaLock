import { LEAK_SERVICE } from '@besalock/core';
import {
  leakHash,
  newId,
  openDeviceNotes,
  passwordMark,
  sealDeviceNotes,
  toBase64Url,
  utf8ToBytes,
  type AccountKey,
} from '@besalock/crypto';
import * as z from 'zod';
import { bytesOf } from './account.ts';

const DAY = 24 * 60 * 60 * 1000;
const WEEK = 7 * DAY;
/** After a failure nothing is tried by itself for this long. */
const PAUSE = 10 * 60 * 1000;
const AT_ONCE = 4;
const GIVE_UP_AFTER = 3;
/** A real answer has about 2000 lines and 90 kB. */
const MAX_ANSWER = 512 * 1024;
/** Every real answer is longer. An empty one would make every password look fine. */
const MIN_LINES = 100;

/** Reads at most what an honest answer needs. */
async function readText(response: Response): Promise<string | undefined> {
  const reader = response.body?.getReader();
  if (reader === undefined) return undefined;
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let [text, length] = ['', 0];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    length += value.length;
    if (length > MAX_ANSWER) {
      await reader.cancel();
      return undefined;
    }
    text += decoder.decode(value, { stream: true });
  }
}

/** Undefined when anything about the answer is wrong. One bad line spoils all of it. */
export function countIn(answer: string, rest: string): number | undefined {
  const lines = answer.replace(/\r?\n$/, '').split(/\r?\n/);
  if (lines.length < MIN_LINES) return undefined;
  const seen = new Set<string>();
  let found = 0;
  for (const line of lines) {
    const [, end, count] = /^([0-9A-F]{35}):(\d{1,12})$/.exec(line) ?? [];
    if (end === undefined || seen.has(end)) return undefined;
    seen.add(end);
    // Lines with 0 are padding: they hide how long the real answer is.
    if (end === rest) found = Number(count);
  }
  return found;
}

/**
 * How often a password was found in leaks. Undefined means "not checked", never "fine".
 * Only the first five characters of the hash leave the device.
 */
export async function timesLeaked(
  request: typeof fetch,
  password: string,
  signal: AbortSignal,
): Promise<number | undefined> {
  const hash = leakHash(password);
  try {
    const response = await request(`${LEAK_SERVICE}/range/${hash.slice(0, 5)}`, {
      headers: { 'Add-Padding': 'true' },
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    });
    if (response.status !== 200) return undefined;
    const answer = await readText(response);
    return answer === undefined ? undefined : countIn(answer, hash.slice(5));
  } catch {
    return undefined;
  }
}

const time = z.int().nonnegative();
const savedNotes = z.strictObject({
  schema: z.literal(1),
  on: z.boolean(),
  failedAt: time.nullable(),
  /** Mark of the password, how often it was found, and when that was asked. */
  results: z.array(z.tuple([z.string().max(32), z.int().min(0), time])).max(100_000),
});

/** What this device knows about leaked passwords. Exists only while unlocked. */
export class LeakNotes {
  readonly #key: AccountKey;
  readonly #accountId: Uint8Array;
  readonly #marks = new Map<string, string>();
  #results = new Map<string, { count: number; at: number }>();
  #failedAt: number | null = null;
  #sealed: string | null;
  on = false;
  progress: { done: number; total: number } | null = null;
  readonly stop = new AbortController();

  /** A box that does not open is dropped: then nothing counts as checked. */
  constructor(key: AccountKey, accountId: Uint8Array, box: string | null) {
    this.#key = key;
    this.#accountId = accountId;
    this.#sealed = null;
    const opened = box === null ? undefined : openDeviceNotes(key, accountId, bytesOf(box));
    if (opened === undefined) return;
    try {
      const saved = savedNotes.parse(JSON.parse(new TextDecoder().decode(opened)));
      this.on = saved.on;
      this.#failedAt = saved.failedAt;
      this.#results = new Map(saved.results.map(([mark, count, at]) => [mark, { count, at }]));
      this.#sealed = box;
    } catch {
      // Written by a newer client.
    }
  }

  /** What may be stored on the device. The same text as long as nothing changed. */
  sealed(): string | null {
    if (this.#sealed === null && (this.on || this.#results.size > 0)) {
      const notes: z.infer<typeof savedNotes> = {
        schema: 1,
        on: this.on,
        failedAt: this.#failedAt,
        results: [...this.#results].map(([mark, { count, at }]) => [mark, count, at]),
      };
      const bytes = utf8ToBytes(JSON.stringify(notes));
      this.#sealed = toBase64Url(sealDeviceNotes(this.#key, this.#accountId, bytes));
    }
    return this.#sealed;
  }

  #mark(password: string): string {
    const known = this.#marks.get(password);
    if (known !== undefined) return known;
    const mark = passwordMark(this.#key, password);
    this.#marks.set(password, mark);
    return mark;
  }
  /** Null: not checked. */
  countOf(password: string): number | null {
    return this.#results.get(this.#mark(password))?.count ?? null;
  }
  /** When the oldest result was asked for. Null before the first one. */
  oldest(passwords: readonly string[]): number | null {
    const times = passwords.flatMap((p) => this.#results.get(this.#mark(p))?.at ?? []);
    return times.length === 0 ? null : times.reduce((a, b) => Math.min(a, b));
  }
  open(passwords: readonly string[]): number {
    return passwords.filter((password) => this.countOf(password) === null).length;
  }

  switch(on: boolean): void {
    this.on = on;
    this.#failedAt = null;
    if (!on) this.#results.clear();
    this.#sealed = null;
  }
  mayTry(now: number): boolean {
    const failed = this.#failedAt;
    return this.on && (failed === null || now - failed > PAUSE || now < failed);
  }
  due(passwords: readonly string[], now: number): string[] {
    return passwords.filter((password) => {
      const at = this.#results.get(this.#mark(password))?.at;
      return at === undefined || now - at > WEEK || at > now;
    });
  }

  /** Asks for each password once, in random order, so that the order says nothing. */
  async check(
    request: typeof fetch,
    passwords: readonly string[],
    now: () => number,
    changed: () => void,
  ): Promise<boolean> {
    const waiting = passwords
      .map((password) => ({ password, order: toBase64Url(newId()) }))
      .sort((a, b) => (a.order < b.order ? -1 : 1));
    const progress = { done: 0, total: waiting.length };
    this.progress = progress;
    changed();
    let failures = 0;
    const work = async () => {
      while (failures < GIVE_UP_AFTER && this.on && !this.stop.signal.aborted) {
        const next = waiting.pop();
        if (next === undefined) return;
        const count = await timesLeaked(request, next.password, this.stop.signal);
        // Switched off or locked while the answer was on its way.
        if (!this.on || this.stop.signal.aborted) return;
        if (count === undefined) failures++;
        else {
          this.#results.set(this.#mark(next.password), { count, at: now() });
          this.#sealed = null;
        }
        progress.done++;
        changed();
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, work));
    this.progress = null;
    this.#failedAt = failures > 0 ? now() : null;
    this.#sealed = null;
    return failures === 0;
  }
  /** Results of passwords that are gone say nothing any more. */
  forgetOthers(passwords: readonly string[]): void {
    const kept = new Set(passwords.map((password) => this.#mark(password)));
    for (const mark of [...this.#results.keys()])
      if (!kept.has(mark)) {
        this.#results.delete(mark);
        this.#sealed = null;
      }
    const present = new Set(passwords);
    for (const password of [...this.#marks.keys()])
      if (!present.has(password)) this.#marks.delete(password);
  }
}
