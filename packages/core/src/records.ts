import { concatBytes, fromBase64Url, toBase64Url } from '@besalock/crypto';

declare const kind: unique symbol;
/** 16 random bytes, written as Base64url. */
export type Id<K extends string> = string & { readonly [kind]: K };
export type UserId = Id<'user'>;
export type CompanyId = Id<'company'>;
export type VaultId = Id<'vault'>;
export type EntryId = Id<'entry'>;

export const ZERO_HASH = new Uint8Array(32);
export const isZero = (bytes: Uint8Array): boolean => bytes.every((byte) => byte === 0);

export function idFrom<T extends Id<string>>(bytes: Uint8Array): T {
  if (bytes.length !== 16) throw new RangeError('An ID has 16 bytes');
  return toBase64Url(bytes) as T;
}
export function idBytes(id: string): Uint8Array {
  const bytes = fromBase64Url(id);
  if (bytes?.length !== 16) throw new RangeError('An ID has 16 bytes');
  return bytes;
}

/** A record as it was signed, with its signature. */
export interface Signed {
  record: Uint8Array;
  signature: Uint8Array;
}

/** Reads a record from front to back. Leaves `ok` false as soon as something is missing. */
export class Reader {
  #at = 0;
  #ok = true;
  readonly #bytes: Uint8Array;
  readonly #view: DataView;
  constructor(bytes: Uint8Array) {
    // Node Buffers share memory on slice(), plain arrays do not.
    this.#bytes = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.length);
    this.#view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  }
  take(length: number): Uint8Array {
    if (!this.#ok || this.#at + length > this.#bytes.length) {
      this.#ok = false;
      return new Uint8Array(length <= 4096 ? length : 0);
    }
    this.#at += length;
    return this.#bytes.slice(this.#at - length, this.#at);
  }
  u8(): number {
    return this.take(1)[0] ?? 0;
  }
  u32(): number {
    const bytes = this.take(4);
    return new DataView(bytes.buffer).getUint32(0);
  }
  u64(): number {
    const bytes = this.take(8);
    const value = Number(new DataView(bytes.buffer).getBigUint64(0));
    if (!Number.isSafeInteger(value)) this.#ok = false;
    return value;
  }
  lp(limit: number): Uint8Array {
    const length = this.u32();
    if (length > limit) this.#ok = false;
    return this.#ok ? this.take(length) : new Uint8Array(0);
  }
  id<T extends Id<string>>(): T {
    return idFrom<T>(this.take(16));
  }
  /** True only when everything fitted and nothing is left over. */
  finished(): boolean {
    return this.#ok && this.#at === this.#view.byteLength;
  }
}

export const join = (...parts: Uint8Array[]): Uint8Array => concatBytes(...parts);
