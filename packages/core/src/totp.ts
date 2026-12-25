import { parseTotpKey, totpCode } from '@besalock/crypto';

/** Current one-time code and the seconds it stays valid, or undefined for an invalid key. */
export function currentTotp(
  key: string,
  now: number,
): { code: string; secondsLeft: number } | undefined {
  const parsed = parseTotpKey(key);
  if (parsed === undefined) return undefined;
  const secondsLeft = parsed.period - (Math.floor(now / 1000) % parsed.period);
  return { code: totpCode(parsed, now), secondsLeft };
}
