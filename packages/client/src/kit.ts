import { apiId, type ApiMethod, type ApiRecovery } from '@besalock/core';
import {
  concatBytes,
  hash,
  openKitNote,
  sealKitNote,
  toBase64Url,
  utf8ToBytes,
  type AccountKey,
  type UnlockKeys,
} from '@besalock/crypto';
import * as z from 'zod';
import { bytesOf } from './account.ts';
import type { KitView } from './contract.ts';
import type { SavedKit } from './storage.ts';

const kitNote = z.strictObject({
  schema: z.literal(1),
  methodId: apiId,
  /** Of the public key and the box, so that neither can be exchanged under the same ID. */
  mark: z.string(),
  /** One more with every new kit. Clocks can be wrong, so the time decides nothing. */
  count: z.int().min(1),
  confirmedAt: z.int().min(0),
});
export type KitNote = z.infer<typeof kitNote>;

/** A kit that is shown on the screen but not confirmed. Lives in memory only. */
export interface OpenKit {
  recoveryKey: string;
  method: ApiMethod;
  count: number;
  /** Null for the kit of the setup, which counts already. */
  change: { replaces: string; unlock: UnlockKeys } | null;
}

const markOf = ({ authKey, wrappedAccountKey }: ApiMethod): string =>
  toBase64Url(hash(concatBytes(bytesOf(authKey), bytesOf(wrappedAccountKey))));
export const sameMethod = (a: ApiMethod, b: ApiMethod): boolean =>
  a.methodId === b.methodId && markOf(a) === markOf(b);

/** Writes and reads what is known about the recovery kits of one account. */
export class KitNotes {
  readonly #key: AccountKey;
  readonly #accountId: Uint8Array;
  constructor(key: AccountKey, accountId: Uint8Array) {
    this.#key = key;
    this.#accountId = accountId;
  }

  seal(method: ApiMethod, count: number, confirmedAt: number): string {
    const { methodId } = method;
    const note: KitNote = { schema: 1, methodId, mark: markOf(method), count, confirmedAt };
    return toBase64Url(sealKitNote(this.#key, this.#accountId, utf8ToBytes(JSON.stringify(note))));
  }

  /** Undefined unless the note was made with the account key, for exactly this method. */
  open(method: ApiMethod, box: string | null): KitNote | undefined {
    const bytes = box === null ? undefined : openKitNote(this.#key, this.#accountId, bytesOf(box));
    if (bytes === undefined) return undefined;
    let json: unknown;
    try {
      json = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      return undefined;
    }
    const note = kitNote.safeParse(json).data;
    return note?.methodId === method.methodId && note.mark === markOf(method) ? note : undefined;
  }

  /**
   * Compares what the server says with what this device knows. Another recovery key is believed
   * only with a newer note, and nobody without the account key can write one.
   */
  learn(known: SavedKit | null, { recovery, note }: ApiRecovery): SavedKit {
    if (known === null) return { method: recovery, note, doubt: null, astray: false, notice: null };
    const mine = this.open(known.method, known.note);
    const theirs = this.open(recovery, note);
    const settled = { doubt: null, astray: false } as const;
    if (sameMethod(known.method, recovery)) {
      const newer = theirs !== undefined && theirs.count >= (mine?.count ?? 0);
      const notice = known.doubt === null ? known.notice : 'kept';
      return { method: known.method, note: newer ? note : known.note, notice, ...settled };
    }
    if (theirs === undefined || theirs.count <= (mine?.count ?? 0))
      return { ...known, astray: true };
    const notice = known.doubt === recovery.methodId ? 'settled' : 'replaced';
    return { method: recovery, note, notice, ...settled };
  }

  view(known: SavedKit | null, asked: boolean): KitView {
    if (known === null)
      return { status: asked ? 'unknown' : 'loading', confirmedAt: null, notice: null };
    const note = this.open(known.method, known.note);
    const state = note === undefined ? (asked ? 'unknown' : 'loading') : 'confirmed';
    return {
      status: known.astray ? 'astray' : state,
      confirmedAt: note?.confirmedAt ?? null,
      notice: known.doubt === null ? known.notice : 'unsure',
    };
  }
}
