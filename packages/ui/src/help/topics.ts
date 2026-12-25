import type { IconName } from '../icon.ts';
import { de } from './texts-de.ts';
import { en } from './texts-en.ts';

/** The help, in the order it is listed. The title of a topic is the text `help.<id>`. */
export const TOPICS = [
  { id: 'start', icon: 'check', part: 'everyone' },
  { id: 'kit', icon: 'lifebuoy', part: 'everyone' },
  { id: 'entries', icon: 'key', part: 'everyone' },
  { id: 'notes', icon: 'note', part: 'everyone' },
  { id: 'vaults', icon: 'vault', part: 'everyone' },
  { id: 'generator', icon: 'dice', part: 'everyone' },
  { id: 'review', icon: 'select', part: 'everyone' },
  { id: 'extension', icon: 'puzzle', part: 'everyone' },
  { id: 'fill', icon: 'lock', part: 'everyone' },
  { id: 'passkeys', icon: 'passkey', part: 'everyone' },
  { id: 'devices', icon: 'device', part: 'everyone' },
  { id: 'install', icon: 'download', part: 'everyone' },
  { id: 'import', icon: 'transfer', part: 'everyone' },
  { id: 'export', icon: 'download', part: 'everyone' },
  { id: 'privacy', icon: 'shield', part: 'everyone' },
  { id: 'keys', icon: 'keyboard', part: 'everyone' },
  { id: 'problems', icon: 'warning', part: 'everyone' },
  { id: 'people', icon: 'people', part: 'owners' },
  { id: 'run', icon: 'server', part: 'operator' },
  { id: 'backup', icon: 'refresh', part: 'operator' },
  { id: 'team', icon: 'all', part: 'operator' },
  { id: 'sign', icon: 'edit', part: 'operator' },
] as const satisfies { id: string; icon: IconName; part: string }[];

export type TopicId = (typeof TOPICS)[number]['id'];
export type HelpTexts = Record<TopicId, string>;
export const HELP = { de, en };
