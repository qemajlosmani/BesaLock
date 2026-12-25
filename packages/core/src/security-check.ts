import type { EntryContent } from './entry-content.ts';
import { strengthOf } from './strength.ts';

export interface SecurityReport {
  /** Found in leaks, the most widespread password first. Empty when nobody asked for it. */
  leaked: { id: string; count: number }[];
  /** IDs of entries with an easily guessed password. */
  weak: string[];
  /** Groups of entries that share one password. */
  reused: string[][];
  /** Entries whose password is older than a year. */
  old: string[];
  checked: number;
}

const YEAR = 365 * 24 * 60 * 60 * 1000;

/**
 * Looks at all passwords on this device. Nothing leaves it: `leaks` is what the client already
 * knows from Have I Been Pwned, and null or missing when it was not asked.
 */
export function checkPasswords(
  entries: readonly { id: string; content: EntryContent; leaks?: number | null }[],
  now: number,
): SecurityReport {
  const report: SecurityReport = { leaked: [], weak: [], reused: [], old: [], checked: 0 };
  const byPassword = new Map<string, string[]>();
  for (const { id, content, leaks } of entries) {
    if (content.type !== 'login') continue;
    const field = content.fields.find((f) => f.id === 'password');
    if (field === undefined || field.value === '') continue;
    report.checked++;
    if (leaks) report.leaked.push({ id, count: leaks });
    if (strengthOf(field.value) === 'weak') report.weak.push(id);
    if (now - field.changedAt > YEAR) report.old.push(id);
    byPassword.set(field.value, [...(byPassword.get(field.value) ?? []), id]);
  }
  report.leaked.sort((a, b) => b.count - a.count);
  report.reused = [...byPassword.values()].filter((ids) => ids.length > 1);
  return report;
}

/** Entries whose password should be changed. Age alone is no reason. */
export const passwordsToChange = ({ leaked, weak, reused }: SecurityReport): Set<string> =>
  new Set([...leaked.map(({ id }) => id), ...weak, ...reused.flat()]);
