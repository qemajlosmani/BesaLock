export interface TextPart {
  text: string;
  /** Null: plain text. */
  href: string | null;
}

const LINK = /\bhttps?:\/\/[^\s<>"'`]+/gi;
/** Characters that change the direction of writing could make an address look like another one. */
const TURNS = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/;
const MAX_LINKS = 500;

/**
 * Splits a text at its web addresses. Everything else stays text: other protocols such as
 * javascript:, and addresses with a user name, which are a common way to hide the real host.
 * Joined together, the parts are always exactly the text.
 */
export function splitLinks(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let done = 0;
  let links = 0;
  for (const match of text.matchAll(LINK)) {
    if (links === MAX_LINKS) break;
    let found = match[0].replace(/[.,;:!?]+$/, '');
    if (found.endsWith(')') && !found.includes('(')) found = found.replace(/[).,;:!?]+$/, '');
    const url = TURNS.test(found) ? null : URL.parse(found);
    if (url === null || url.username !== '' || url.password !== '') continue;
    if (match.index > done) parts.push({ text: text.slice(done, match.index), href: null });
    parts.push({ text: found, href: url.href });
    done = match.index + found.length;
    links++;
  }
  if (done < text.length) parts.push({ text: text.slice(done), href: null });
  return parts;
}
