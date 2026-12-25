import { hmac } from '@noble/hashes/hmac.js';
import { sha1 } from '@noble/hashes/legacy.js';
import { sha256, sha512 } from '@noble/hashes/sha2.js';

const HASHES = { SHA1: sha1, SHA256: sha256, SHA512: sha512 } as const;

export interface TotpKey {
  secret: Uint8Array;
  algorithm: keyof typeof HASHES;
  digits: number;
  period: number;
}

function decodeBase32(text: string): Uint8Array | undefined {
  const clean = text.toUpperCase().replace(/[\s-]/g, '').replace(/=+$/, '');
  if (clean === '' || !/^[A-Z2-7]+$/.test(clean)) return undefined;
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const character of clean) {
    buffer = (buffer << 5) | 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(character);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
      buffer &= (1 << bits) - 1;
    }
  }
  return bytes.length === 0 ? undefined : Uint8Array.from(bytes);
}

/** Reads a plain Base32 key or an `otpauth://totp/` address. */
export function parseTotpKey(text: string): TotpKey | undefined {
  if (!text.trim().toLowerCase().startsWith('otpauth:')) {
    const secret = decodeBase32(text);
    return secret && { secret, algorithm: 'SHA1', digits: 6, period: 30 };
  }
  const url = URL.parse(text.trim());
  if (url === null || !/^(\/\/)?totp(\/|$)/i.test(url.host + url.pathname)) return undefined;
  const secret = decodeBase32(url.searchParams.get('secret') ?? '');
  const algorithm = (url.searchParams.get('algorithm') ?? 'SHA1').toUpperCase().replace('-', '');
  const digits = Number(url.searchParams.get('digits') ?? 6);
  const period = Number(url.searchParams.get('period') ?? 30);
  if (secret === undefined || !(algorithm in HASHES)) return undefined;
  if (!Number.isInteger(digits) || digits < 6 || digits > 8) return undefined;
  if (!Number.isInteger(period) || period < 10 || period > 120) return undefined;
  return { secret, algorithm: algorithm as TotpKey['algorithm'], digits, period };
}

/** One-time code of RFC 6238 for a time in milliseconds. */
export function totpCode(key: TotpKey, now: number): string {
  const counter = new Uint8Array(8);
  new DataView(counter.buffer).setBigUint64(0, BigInt(Math.floor(now / 1000 / key.period)));
  const mac = hmac(HASHES[key.algorithm], key.secret, counter);
  const offset = (mac.at(-1) ?? 0) & 0xf;
  const number = new DataView(mac.buffer, mac.byteOffset).getUint32(offset) & 0x7fffffff;
  return String(number % 10 ** key.digits).padStart(key.digits, '0');
}
