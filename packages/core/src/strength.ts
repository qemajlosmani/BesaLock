export type Strength = 'weak' | 'fair' | 'strong';

const COMMON =
  /pass(wor[dt])?|kennwort|qwert[yz]|admin|welcome|willkommen|letmein|hallo|sommer|winter|summer|iloveyou|dragon|monkey|geheim|secret|login|test/gi;

/**
 * Rough number of guesses in bits. It only has to separate clearly weak passwords from good
 * ones, so it is cautious: known words, years, runs and repeats count for little.
 */
export function estimateBits(password: string): number {
  const reduced = password
    .replace(COMMON, 'a')
    .replace(/(19|20)\d\d/g, '1')
    .replace(/(.)\1+/g, '$1');
  let steps = 0;
  const characters = [...reduced];
  characters.forEach((character, index) => {
    const previous = characters[index - 1];
    const distance =
      previous === undefined ? 9 : (character.codePointAt(0) ?? 0) - (previous.codePointAt(0) ?? 0);
    steps += Math.abs(distance) === 1 ? 0.3 : 1;
  });
  let pool = 0;
  if (/[a-z]/.test(reduced)) pool += 26;
  if (/[A-Z]/.test(reduced)) pool += 26;
  if (/\d/.test(reduced)) pool += 10;
  if (/[^a-zA-Z\d]/.test(reduced)) pool += 20;
  const unique = new Set(characters).size;
  return pool === 0 ? 0 : Math.min(steps, unique * 2) * Math.log2(pool);
}

export function strengthOf(password: string): Strength {
  const bits = estimateBits(password);
  if (bits < 45) return 'weak';
  return bits < 70 ? 'fair' : 'strong';
}

/** Lowest strength accepted for the passphrase that protects an account. */
export function passphraseAccepted(passphrase: string): boolean {
  return passphrase.length >= 12 && strengthOf(passphrase) !== 'weak';
}
