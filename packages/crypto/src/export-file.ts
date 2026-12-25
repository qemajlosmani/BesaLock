import { BOX_OVERHEAD, BOX_TYPES, kdf, openBox, sealBox } from './box.ts';
import { concatBytes, equalBytes, u8, utf8ToBytes } from './bytes.ts';
import { asKey, randomBytes, type Key } from './keys.ts';
import { stretch } from './unlock.ts';

const MAGIC = utf8ToBytes('BESALOCK');
const FORMAT = 1;
const HEADER = MAGIC.length + 1 + 16;

const fileKey = (passphrase: string, salt: Uint8Array): Key<'export'> =>
  asKey(kdf(stretch(passphrase, salt), salt, 'besalock/v1/export'));

/** Not exported from the package. `seeds` makes the result repeatable for test vectors. */
export function sealExportWith(
  passphrase: string,
  content: Uint8Array,
  seeds: { salt: Uint8Array; nonce: Uint8Array },
): Uint8Array {
  const header = concatBytes(MAGIC, u8(FORMAT), seeds.salt);
  const key = fileKey(passphrase, seeds.salt);
  return concatBytes(header, sealBox(BOX_TYPES.exportFile, key, header, content, seeds.nonce));
}

/** Protected by the passphrase alone, because the file may have to be opened without an account. */
export const sealExport = (passphrase: string, content: Uint8Array): Uint8Array =>
  sealExportWith(passphrase, content, { salt: randomBytes(16), nonce: randomBytes(24) });

export const isExport = (file: Uint8Array): boolean =>
  file.length >= HEADER + BOX_OVERHEAD && equalBytes(file.subarray(0, MAGIC.length), MAGIC);

export function openExport(passphrase: string, file: Uint8Array): Uint8Array | undefined {
  if (!isExport(file) || file[MAGIC.length] !== FORMAT) return undefined;
  const header = file.slice(0, HEADER);
  const key = fileKey(passphrase, header.slice(-16));
  return openBox(BOX_TYPES.exportFile, key, header, file.subarray(HEADER));
}
