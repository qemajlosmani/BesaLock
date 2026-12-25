/** Fills an array with random bytes. Passed in, so that tests are repeatable. */
export type RandomBytes = (length: number) => Uint8Array;

export interface PasswordOptions {
  kind: 'characters' | 'syllables';
  /** Characters, or groups of syllables. */
  length: number;
  digits: boolean;
  symbols: boolean;
}

export const DEFAULT_PASSWORD_OPTIONS: PasswordOptions = {
  kind: 'characters',
  length: 20,
  digits: true,
  symbols: true,
};

// Characters that are easily mixed up (I, l, O, 0, 1) are left out.
const LETTERS = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ';
const DIGITS = '23456789';
const SYMBOLS = '!#%+:=?@-_.*';
const CONSONANTS = 'bdfgklmnprstvwxz';
const VOWELS = 'aeiou';

/** Unbiased number below `limit` (at most 256). */
function below(limit: number, random: RandomBytes): number {
  const usable = 256 - (256 % limit);
  for (;;) {
    for (const byte of random(16)) if (byte < usable) return byte % limit;
  }
}

function pick(alphabet: string, random: RandomBytes): string {
  return alphabet.charAt(below(alphabet.length, random));
}

export function generatePassword(options: PasswordOptions, random: RandomBytes): string {
  if (options.kind === 'syllables') {
    const groups = Math.min(Math.max(Math.trunc(options.length), 4), 10);
    const words = Array.from({ length: groups }, () =>
      Array.from({ length: 3 }, () => pick(CONSONANTS, random) + pick(VOWELS, random)).join(''),
    );
    return words.join('-') + (options.digits ? pick(DIGITS, random) : '');
  }
  const length = Math.min(Math.max(Math.trunc(options.length), 8), 128);
  const required = [
    /[a-z]/,
    /[A-Z]/,
    ...(options.digits ? [/\d/] : []),
    ...(options.symbols ? [/[^a-z\d]/i] : []),
  ];
  const alphabet = LETTERS + (options.digits ? DIGITS : '') + (options.symbols ? SYMBOLS : '');
  // Drawing the whole password again keeps every allowed password equally likely.
  for (;;) {
    const password = Array.from({ length }, () => pick(alphabet, random)).join('');
    if (required.every((pattern) => pattern.test(password))) return password;
  }
}
