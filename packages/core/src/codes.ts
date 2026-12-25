import {
  concatBytes,
  equalBytes,
  fromBase64Url,
  hash,
  toBase64Url,
  u8,
  utf8ToBytes,
} from '@besalock/crypto';
import { idBytes, idFrom, type CompanyId, type UserId } from './records.ts';

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

function toBase32(bytes: Uint8Array): string {
  let text = '';
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      text += ALPHABET.charAt((buffer >> bits) & 31);
    }
    buffer &= (1 << bits) - 1;
  }
  if (bits > 0) text += ALPHABET.charAt((buffer << (5 - bits)) & 31);
  return text.replace(/(.{5})(?=.)/g, '$1-');
}

/** Crockford's rules: O is 0, I and L are 1, case and dashes do not matter. */
function fromBase32(text: string): Uint8Array | undefined {
  const clean = text.toUpperCase().replace(/[\s-]/g, '').replaceAll('O', '0').replace(/[IL]/g, '1');
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const character of clean) {
    const value = ALPHABET.indexOf(character);
    if (value < 0) return undefined;
    buffer = (buffer << 5) | value;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
      buffer &= (1 << bits) - 1;
    }
  }
  return bits < 5 && buffer === 0 ? Uint8Array.from(bytes) : undefined;
}

const CHECK_LENGTH = 4;
const withCheck = (data: Uint8Array) =>
  toBase32(concatBytes(data, hash(data).subarray(0, CHECK_LENGTH)));
function checked(text: string): Uint8Array | undefined {
  const bytes = fromBase32(text);
  if (bytes === undefined || bytes.length <= CHECK_LENGTH) return undefined;
  const data = bytes.slice(0, -CHECK_LENGTH);
  const check = hash(data).subarray(0, CHECK_LENGTH);
  return equalBytes(check, bytes.subarray(-CHECK_LENGTH)) ? data : undefined;
}

/**
 * Origin of a server address. Plain http only on this computer, because sessions are not
 * protected without TLS.
 */
export function serverOrigin(address: string): string | undefined {
  const url = URL.parse(address.includes('://') ? address : `https://${address}`);
  if (url === null) return undefined;
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  return url.protocol === 'https:' || (url.protocol === 'http:' && local) ? url.origin : undefined;
}

/** First 16 bytes of the hash of the first root key. Names a company for good. */
export type CompanyPin = Uint8Array;
export const companyPin = (firstRootKey: Uint8Array): CompanyPin => hash(firstRootKey).slice(0, 16);

export interface SetupCode {
  server: string;
  accountId: UserId;
  secretKey: Uint8Array;
  pin: CompanyPin;
}

export function encodeSetupCode(code: SetupCode): string {
  const server = utf8ToBytes(code.server);
  return withCheck(
    concatBytes(
      u8(1),
      u8(server.length),
      server,
      idBytes(code.accountId),
      code.secretKey,
      code.pin,
    ),
  );
}

export function decodeSetupCode(text: string): SetupCode | undefined {
  const data = checked(text);
  if (data?.[0] !== 1) return undefined;
  const length = data[1] ?? 0;
  if (data.length !== 2 + length + 48) return undefined;
  const address = new TextDecoder().decode(data.subarray(2, 2 + length));
  if (serverOrigin(address) !== address) return undefined;
  const rest = data.slice(2 + length);
  return {
    server: address,
    accountId: idFrom(rest.slice(0, 16)),
    secretKey: rest.slice(16, 32),
    pin: rest.slice(32),
  };
}

export const encodeRecoveryKey = (key: Uint8Array): string => withCheck(concatBytes(u8(1), key));
export function decodeRecoveryKey(text: string): Uint8Array | undefined {
  const data = checked(text);
  return data?.[0] === 1 && data.length === 33 ? data.slice(1) : undefined;
}

export interface InvitationLink {
  server: string;
  invitationId: string;
  secret: Uint8Array;
  companyId: CompanyId;
  /** Hash of the root key that was valid when the link was made. */
  rootKeyHash: Uint8Array;
}

/** Everything secret is after "#", which browsers never send. */
export function encodeInvitation(link: InvitationLink): string {
  const data = concatBytes(
    u8(1),
    idBytes(link.invitationId),
    link.secret,
    idBytes(link.companyId),
    link.rootKeyHash,
  );
  return `${link.server}/#invite=${toBase64Url(data)}`;
}

export function decodeInvitation(text: string): InvitationLink | undefined {
  const url = URL.parse(text.trim());
  const server = url === null ? undefined : serverOrigin(url.origin);
  const data = url?.hash.startsWith('#invite=') ? fromBase64Url(url.hash.slice(8)) : undefined;
  if (server === undefined || data?.length !== 81 || data[0] !== 1) return undefined;
  return {
    server,
    invitationId: idFrom(data.slice(1, 17)),
    secret: data.slice(17, 33),
    companyId: idFrom(data.slice(33, 49)),
    rootKeyHash: data.slice(49),
  };
}

/** 24 digits (about 80 bits) that stand for a person's public keys. */
export function safetyCode(user: {
  id: UserId;
  signingKey: Uint8Array;
  sharingKey: Uint8Array;
}): string {
  const digest = hash(
    concatBytes(
      utf8ToBytes('besalock/v1/safety-code'),
      idBytes(user.id),
      user.signingKey,
      user.sharingKey,
    ),
  );
  const view = new DataView(digest.buffer, digest.byteOffset);
  return Array.from({ length: 6 }, (_, i) =>
    String(view.getUint32(i * 4) % 10_000).padStart(4, '0'),
  ).join(' ');
}
