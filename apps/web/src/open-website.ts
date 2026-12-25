import type { EntryContent } from '@besalock/client';
import { websiteOf } from '@besalock/ui';

/** Opens the first address of an entry in a new tab. Call it right after a click. */
export function openWebsite(content: EntryContent): void {
  const address = content.urls.map(websiteOf).find((url) => url !== null);
  if (address) window.open(address, '_blank', 'noopener,noreferrer');
}
