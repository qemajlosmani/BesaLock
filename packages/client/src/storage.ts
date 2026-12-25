import {
  accountKeysResponse,
  apiEntry,
  apiId,
  apiMethod,
  apiSigned,
  apiVaultRecord,
  apiVaultSetup,
} from '@besalock/core';
import * as z from 'zod';

/**
 * Where a client keeps its one file: IndexedDB in the web app, `chrome.storage.local` in the
 * extension, a file in the CLI. It holds only what the server may know as well, and the Secret
 * Key. Never a passphrase, an unwrapped key or readable content.
 */
export interface DeviceStorage {
  read(): Promise<string | null>;
  write(text: string): Promise<void>;
  clear(): Promise<void>;
}

/**
 * Memory that survives a restart of the extension's background script, but never reaches the
 * disk (`chrome.storage.session`). Only the extension passes one in.
 */
export interface SessionMemory {
  read(): Promise<string | null>;
  write(text: string): Promise<void>;
  clear(): Promise<void>;
}

const base64 = z.string().regex(/^[A-Za-z0-9_-]*$/);

const savedHead = z.tuple([z.int(), base64, z.boolean()]);
export const savedCache = z.strictObject({
  cursor: z.int().min(0),
  companyLog: z.array(apiSigned),
  rootWrap: base64.nullable(),
  vaults: z.array(
    z.strictObject({
      vaultId: apiId,
      info: apiVaultSetup.shape.info,
      log: z.array(apiVaultRecord),
      entries: z.array(apiEntry),
    }),
  ),
  /** Newest positions of vaults this person was removed from, in case they come back. */
  ended: z.array(
    z.strictObject({
      vaultId: apiId,
      seq: z.int(),
      hash: base64,
      heads: z.array(z.tuple([apiId, savedHead])),
    }),
  ),
});
export type SavedCache = z.infer<typeof savedCache>;

/** What this device knows about the recovery kit, see kit.ts. */
export const savedKit = z.strictObject({
  method: apiMethod,
  note: base64.nullable(),
  /** Sent to the server without hearing whether it counts. */
  doubt: apiId.nullable(),
  /** The server shows another recovery key and cannot prove that a device of this person made it. */
  astray: z.boolean(),
  notice: z.enum(['replaced', 'settled', 'kept']).nullable(),
});
export type SavedKit = z.infer<typeof savedKit>;

export const savedDevice = z.strictObject({
  format: z.literal(1),
  server: z.string(),
  deviceId: apiId,
  secretKey: base64,
  /** Names the company for good, see "Setup code" in docs/data-formats.md. */
  pin: base64,
  keys: accountKeysResponse,
  /** Checked name of the company, for the lock screen. Absent in what older clients stored. */
  companyName: z.string().default(''),
  /** Null after this device was signed out. The next unlock signs in again. */
  token: base64.nullable(),
  /** Private vault that is created as soon as an owner has confirmed this person. */
  firstVault: z.strictObject({ vaultId: apiId, wrapped: base64, info: base64 }).nullable(),
  /** Sealed for this device, see `LeakNotes`. Absent in what older clients stored. */
  leaks: base64.nullable().default(null),
  /** Absent in what older clients stored. */
  kit: savedKit.nullable().default(null),
  cache: savedCache,
});
export type SavedDevice = z.infer<typeof savedDevice>;

export const EMPTY_CACHE: SavedCache = {
  cursor: 0,
  companyLog: [],
  rootWrap: null,
  vaults: [],
  ended: [],
};

/** Keeps everything in memory. For tests, and for people who want nothing on the disk. */
export class MemoryStorage implements DeviceStorage {
  text: string | null = null;
  read() {
    return Promise.resolve(this.text);
  }
  write(text: string) {
    this.text = text;
    return Promise.resolve();
  }
  clear() {
    this.text = null;
    return Promise.resolve();
  }
}
