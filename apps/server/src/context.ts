import {
  applyCompanyRecord,
  applyVaultRecord,
  type ApiVaultRecord,
  type CompanyId,
  type CompanyState,
  type SignedVaultRecord,
  type VaultId,
  type VaultState,
} from '@besalock/core';
import { fromBase64Url } from '@besalock/crypto';
import type { Database } from './db/database.ts';
import { RateLimit } from './rate-limit.ts';
import { Refusal } from './refusal.ts';
import { Signals } from './sync/signals.ts';

export interface Config {
  /** Address people type into the browser. Part of every sign-in signature. */
  origin: string;
  /** Believe the address in X-Forwarded-For. Only behind our own proxy. */
  trustProxy: boolean;
}

/** Who is asking. Every service function that needs a signed-in user takes one. */
export interface Caller {
  userId: string;
  deviceId: string;
  companyId: CompanyId;
}

export const buffer = (text: string): Buffer => {
  const bytes = fromBase64Url(text);
  if (bytes === undefined) throw new Refusal('invalid_request');
  return Buffer.from(bytes);
};
export const text = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64url');

export function readVaultRecord(record: ApiVaultRecord): SignedVaultRecord {
  return {
    record: buffer(record.record),
    signature: buffer(record.signature),
    wraps: new Map(
      record.wraps.map((w) => [w.recipientId as never, new Uint8Array(buffer(w.wrapped))]),
    ),
    snapshot:
      record.snapshot &&
      new Map(
        record.snapshot.map((s) => [
          s.entryId as never,
          { version: s.version, hash: new Uint8Array(buffer(s.hash)) },
        ]),
      ),
  };
}

/** What all features share: database, clock, live signals and the verified logs. */
export class Context {
  readonly db: Database;
  readonly config: Config;
  readonly now: () => number;
  readonly signals = new Signals();
  readonly signIns: RateLimit;
  readonly #companies = new Map<string, CompanyState>();
  readonly #vaults = new Map<string, VaultState>();

  constructor(db: Database, config: Config, now: () => number = Date.now) {
    this.db = db;
    this.config = config;
    this.now = now;
    this.signIns = new RateLimit(now);
  }

  /** The verified company log. Read from the database once, then kept in memory. */
  company(id: CompanyId): CompanyState {
    const known = this.#companies.get(id);
    if (known !== undefined) return known;
    let state: CompanyState | null = null;
    for (const row of this.db.companyRecords(id)) {
      state = applyCompanyRecord(state, row, id) ?? null;
      if (state === null) throw new Error('The company log in the database is damaged');
    }
    if (state === null) throw new Refusal('not_found');
    this.#companies.set(id, state);
    return state;
  }
  vaultState(id: VaultId, companyId: CompanyId): VaultState {
    const known = this.#vaults.get(id);
    if (known !== undefined) return known;
    const company = this.company(companyId);
    let state: VaultState | null = null;
    for (const row of this.db.vaultRecords(id)) {
      const signed = readVaultRecord({
        record: text(row.record),
        signature: text(row.signature),
        wraps: JSON.parse(row.wraps) as ApiVaultRecord['wraps'],
        snapshot:
          row.snapshot === null ? null : (JSON.parse(row.snapshot) as ApiVaultRecord['snapshot']),
      });
      state = applyVaultRecord(state, signed, id, company) ?? null;
      if (state === null) throw new Error('A vault log in the database is damaged');
    }
    if (state === null) throw new Refusal('not_found');
    this.#vaults.set(id, state);
    return state;
  }

  /**
   * One change: database rows and activity together, or nothing. The new log states are
   * remembered only after the database has accepted everything.
   */
  change<T>(
    companyId: CompanyId,
    work: (change: number, keep: { company?: CompanyState; vault?: VaultState }) => T,
  ): T {
    const keep: { company?: CompanyState; vault?: VaultState } = {};
    const result = this.db.transaction(() => work(this.db.nextChange(), keep));
    if (keep.company !== undefined) this.#companies.set(companyId, keep.company);
    if (keep.vault !== undefined) this.#vaults.set(keep.vault.vaultId, keep.vault);
    this.signals.send(companyId);
    return result;
  }

  log(
    companyId: string,
    actorId: string | null,
    action: string,
    about: { vaultId?: string; subjectId?: string | null } = {},
  ): void {
    this.db.addActivity({ at: this.now(), companyId, actorId, action, ...about });
  }
}
