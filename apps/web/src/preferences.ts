import { Injectable, signal } from '@angular/core';

const LOCK_AFTER = 'besalock.lock-after';
const SUBGROUPS = 'besalock.subgroups';
const VAULTS = 'besalock.vaults';
const TURNED = 'besalock.tree';
const KIT = 'besalock.kit-reminder';
export const LOCK_CHOICES = [1, 5, 10, 30, 60] as const;

/** Settings of this browser. Nothing secret belongs here. */
@Injectable({ providedIn: 'root' })
export class Preferences {
  readonly lockAfter = signal(readLockAfter());
  /** A group shows the entries of the groups inside it too. */
  readonly subgroups = signal(localStorage.getItem(SUBGROUPS) !== 'no');
  /** The column with the vaults is open. A phone shows it only when asked. */
  readonly vaults = signal(localStorage.getItem(VAULTS) !== 'no');
  /** Vaults that were closed and groups that were opened. Random IDs, never names. */
  readonly turned = signal<ReadonlySet<string>>(readTurned());

  /** Account and state for which the reminder about the recovery kit was closed. */
  readonly kitReminder = signal(localStorage.getItem(KIT) ?? '');

  setKitReminder(closedFor: string): void {
    this.kitReminder.set(closedFor);
    localStorage.setItem(KIT, closedFor);
  }
  setLockAfter(minutes: number): void {
    this.lockAfter.set(minutes);
    localStorage.setItem(LOCK_AFTER, String(minutes));
  }
  setSubgroups(on: boolean): void {
    this.subgroups.set(on);
    localStorage.setItem(SUBGROUPS, on ? 'yes' : 'no');
  }
  setVaults(open: boolean): void {
    this.vaults.set(open);
    localStorage.setItem(VAULTS, open ? 'yes' : 'no');
  }
  /** Forgets what is not there any more, so that the list does not grow for ever. */
  turn(id: string, existing: readonly string[]): void {
    const turned = new Set(existing.filter((other) => this.turned().has(other)));
    if (!turned.delete(id)) turned.add(id);
    this.turned.set(turned);
    localStorage.setItem(TURNED, JSON.stringify([...turned]));
  }
}

function readLockAfter(): number {
  const saved = Number(localStorage.getItem(LOCK_AFTER));
  return LOCK_CHOICES.find((minutes) => minutes === saved) ?? 10;
}
function readTurned(): Set<string> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(TURNED) ?? '[]');
    return new Set(Array.isArray(saved) ? saved.filter((id) => typeof id === 'string') : []);
  } catch {
    return new Set();
  }
}
