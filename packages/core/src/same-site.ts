import { parse } from 'tldts';

/**
 * Whether two hosts belong to the same owner, such as google.com and accounts.google.com. Uses the
 * public suffix list, in which shared hosts such as github.io count as an ending of their own.
 * Good enough to ask a person about an address. Never good enough to fill in a login.
 */
export function sameSite(one: string, other: string): boolean {
  const site = siteOf(one);
  return site !== null && site === siteOf(other);
}

/** Null for unknown endings, names without a dot, IP addresses and hosts with a port. */
function siteOf(host: string): string | null {
  if (host.includes(':')) return null;
  const { domain, isIcann, isPrivate } = parse(host, { allowPrivateDomains: true });
  return isIcann === true || isPrivate === true ? domain : null;
}
