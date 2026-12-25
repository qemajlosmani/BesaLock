import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { isIPv4 } from 'node:net';

/** ASN.1 in its fixed form (DER): a tag, a length, the content. */
function der(tag: number, ...content: readonly Uint8Array[]): Buffer {
  const all = Buffer.concat(content);
  if (all.length < 128) return Buffer.concat([Buffer.from([tag, all.length]), all]);
  const size = Buffer.from(all.length.toString(16).padStart(all.length > 255 ? 4 : 2, '0'), 'hex');
  return Buffer.concat([Buffer.from([tag, 0x80 + size.length]), size, all]);
}
const seq = (...parts: readonly Uint8Array[]) => der(0x30, ...parts);
const id = (hex: string) => der(0x06, Buffer.from(hex, 'hex'));
const YES = der(0x01, Buffer.from([0xff]));
const extension = (oid: string, critical: boolean, value: Uint8Array) =>
  seq(id(oid), ...(critical ? [YES] : []), der(0x04, value));

const ECDSA_SHA256 = seq(id('2a8648ce3d040302'));
/** `YYMMDDHHMMSSZ`. This short form holds until 2049. */
const time = (ms: number) =>
  der(0x17, Buffer.from(`${new Date(ms).toISOString().replace(/\D/g, '').slice(2, 14)}Z`));

/** A name from the network, or an IPv4 address. Null: neither. */
export function nasAddress(text: string): string | null {
  const address = text.trim().toLowerCase();
  if (isIPv4(address)) return address;
  const label = '[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?';
  const name = new RegExp(`^(${label}\\.)+(?=[a-z])${label}$`);
  return address.length <= 253 && name.test(address) ? address : null;
}

/**
 * A root certificate that can vouch for this one address and for no other website. Whoever steals
 * its key from the NAS can therefore not imitate a bank to a device that trusts it.
 */
export function makeRoot(address: string, now: number): { certificate: string; key: string } {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const spki = publicKey.export({ type: 'spki', format: 'der' });
  const serial = randomBytes(16);
  // Positive, and without a leading zero.
  serial.writeUInt8((serial.readUInt8(0) & 0x7f) | 0x40, 0);
  const name = seq(der(0x31, seq(id('550403'), der(0x0c, Buffer.from(`BesaLock ${address}`)))));

  const dns = (value: string) => seq(der(0x82, Buffer.from(value)));
  const ip = (...bytes: number[]) => seq(der(0x87, Buffer.from(bytes)));
  const noIp6 = ip(...Array<number>(32).fill(0));
  const byIp = isIPv4(address);
  const allowed = byIp ? ip(...address.split('.').map(Number), 255, 255, 255, 255) : dns(address);
  // A kind of name that is not mentioned would be allowed without a limit.
  const refused = byIp ? [dns(''), noIp6] : [ip(...Array<number>(8).fill(0)), noIp6];

  const point = spki.subarray(-65);
  const body = seq(
    der(0xa0, der(0x02, Buffer.from([2]))),
    der(0x02, serial),
    ECDSA_SHA256,
    name,
    seq(time(now - 86_400_000), time(now + 3650 * 86_400_000)),
    name,
    spki,
    der(
      0xa3,
      seq(
        // An authority, with one more level below it. It signs certificates and nothing else.
        extension('551d13', true, seq(YES, der(0x02, Buffer.from([1])))),
        extension('551d0f', true, der(0x03, Buffer.from([1, 0x06]))),
        extension('551d1e', false, seq(der(0xa0, allowed), der(0xa1, ...refused))),
        extension('551d0e', false, der(0x04, createHash('sha1').update(point).digest())),
      ),
    ),
  );
  const signature = sign('sha256', body, privateKey);
  const whole = seq(body, ECDSA_SHA256, der(0x03, Buffer.from([0]), signature));
  const lines = whole.toString('base64').match(/.{1,64}/g) ?? [];
  return {
    certificate: `-----BEGIN CERTIFICATE-----\n${lines.join('\n')}\n-----END CERTIFICATE-----\n`,
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  };
}
