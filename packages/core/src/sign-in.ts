import { lp, sign, utf8ToBytes, verify, type AuthSeed } from '@besalock/crypto';
import { idBytes, join } from './records.ts';

export interface SignInParts {
  /** The origin the client really connected to. A fake server's origin is worthless elsewhere. */
  origin: string;
  accountId: string;
  deviceId: string;
  challenge: Uint8Array;
}

const message = (parts: SignInParts) =>
  join(
    lp(utf8ToBytes(parts.origin)),
    idBytes(parts.accountId),
    idBytes(parts.deviceId),
    parts.challenge,
  );

export const signSignIn = (parts: SignInParts, key: AuthSeed): Uint8Array =>
  sign('auth', key, message(parts));

export const verifySignIn = (
  parts: SignInParts,
  authKey: Uint8Array,
  signature: Uint8Array,
): boolean => verify('auth', authKey, message(parts), signature);
