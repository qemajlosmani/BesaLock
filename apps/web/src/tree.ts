import { ApplicationRef, computed, inject, Injectable, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { mayPlaceGroup, type EntryView, type GroupView } from '@besalock/client';
import { I18n } from '@besalock/ui';
import { Preferences } from './preferences.ts';
import { Store } from './store.ts';

/** What is asked about a group in a dialog. */
export type GroupTask =
  | { kind: 'create'; vaultId: string; parent: GroupView | null }
  | { kind: 'rename' | 'move' | 'delete'; group: GroupView };

/** What is being dragged. Never leaves this page: the browser's drag data stays empty. */
export type Dragged =
  { kind: 'entries'; entries: readonly EntryView[] } | { kind: 'group'; group: GroupView };

export interface Target {
  vaultId: string;
  /** Null: directly in the vault. */
  groupId: string | null;
}

/** The vaults with their groups in the overview: what is open, counted, chosen and dragged. */
@Injectable({ providedIn: 'root' })
export class Tree {
  readonly #store = inject(Store);
  readonly #router = inject(Router);
  readonly #preferences = inject(Preferences);
  readonly #i18n = inject(I18n);
  readonly #app = inject(ApplicationRef);
  readonly #event = toSignal(this.#router.events);

  readonly place = computed(
    () => {
      this.#event();
      const { pathname, searchParams } = new URL(this.#router.url, location.origin);
      const get = (name: string) => searchParams.get(name);
      return { path: pathname, vault: get('vault'), group: get('group'), view: get('view') };
    },
    { equal: (a, b) => JSON.stringify(a) === JSON.stringify(b) },
  );
  /** The group whose menu is open. */
  readonly menu = signal<GroupView | null>(null);
  /** The button the menu belongs to. */
  opener: HTMLElement | null = null;
  readonly task = signal<GroupTask | null>(null);
  readonly dragged = signal<Dragged | null>(null);
  /** Entries dropped on another vault. That changes who can read them, so it is asked first. */
  readonly asked = signal<{ entries: readonly EntryView[]; target: Target } | null>(null);
  /** Read out after something was moved. */
  readonly said = signal('');

  /** As many as a click on the group shows. */
  readonly counts = computed<ReadonlyMap<string, number>>(() => {
    const counts = new Map(this.#store.groups().map(({ id }) => [id, 0]));
    const add = (id: string | null, n: number) => {
      if (id !== null) counts.set(id, (counts.get(id) ?? 0) + n);
    };
    for (const { groupId } of this.#store.entries()) add(groupId, 1);
    if (this.#preferences.subgroups())
      // Parents come before children, so from behind every group is complete when it is added.
      for (const { id, parentId } of [...this.#store.groups()].reverse())
        add(parentId, counts.get(id) ?? 0);
    return counts;
  });

  openMenu(group: GroupView, event: Event): void {
    this.opener = event.currentTarget as HTMLElement;
    this.menu.set(group);
    // The browser opens the menu right after this and puts the focus on its first line, so that
    // the line has to be there already.
    this.#app.tick();
  }
  children(vaultId: string, parentId: string | null): GroupView[] {
    return this.#store.groups().filter((g) => g.vaultId === vaultId && g.parentId === parentId);
  }
  group(id: string | null | undefined): GroupView | undefined {
    return this.#store.groups().find((group) => group.id === id);
  }
  mayChange(vaultId: string): boolean {
    return this.#store.online() && this.#store.writableVaults().some(({ id }) => id === vaultId);
  }

  /** Vaults start open and groups closed. Only what differs from that is remembered. */
  isOpen({ vaultId, groupId }: Target): boolean {
    const turned = this.#preferences.turned();
    return groupId === null ? !turned.has(vaultId) : turned.has(groupId);
  }
  setOpen(target: Target, open: boolean): void {
    if (this.isOpen(target) !== open)
      this.#preferences.turn(target.groupId ?? target.vaultId, [
        ...this.#store.vaults().map(({ id }) => id),
        ...this.#store.groups().map(({ id }) => id),
      ]);
  }
  /** Opens everything above, so that the target can be seen. */
  reveal({ vaultId, groupId }: Target): void {
    this.setOpen({ vaultId, groupId: null }, true);
    for (let at = this.group(groupId)?.parentId; at; at = this.group(at)?.parentId)
      this.setOpen({ vaultId, groupId: at }, true);
  }
  async show({ vaultId, groupId }: Target): Promise<void> {
    this.reveal({ vaultId, groupId });
    await this.#router.navigate(['/'], { queryParams: { vault: vaultId, group: groupId } });
  }

  accepts({ vaultId, groupId }: Target): boolean {
    const dragged = this.dragged();
    if (dragged === null || this.#store.busy() || !this.mayChange(vaultId)) return false;
    if (dragged.kind === 'entries')
      return dragged.entries.some((e) => e.vaultId !== vaultId || e.groupId !== groupId);
    const { group } = dragged;
    if (group.vaultId !== vaultId || group.parentId === groupId) return false;
    const inVault = this.#store.groups().filter((other) => other.vaultId === vaultId);
    return mayPlaceGroup(inVault, group.id, groupId);
  }
  async drop(target: Target): Promise<void> {
    const dragged = this.dragged();
    const accepted = this.accepts(target);
    this.dragged.set(null);
    if (dragged === null || !accepted) return;
    if (dragged.kind === 'group') {
      await this.moveGroup(dragged.group, target.groupId);
      return;
    }
    const { entries } = dragged;
    if (entries.some((entry) => entry.vaultId !== target.vaultId)) {
      this.asked.set({ entries, target });
      return;
    }
    const ids = entries.map((entry) => entry.id);
    if (await this.#store.run((c) => c.moveEntries(target.vaultId, ids, target.groupId)))
      this.said.set(this.#i18n.t('move.done', { n: ids.length, place: this.nameOf(target) }));
  }
  async moveGroup(group: GroupView, parentId: string | null): Promise<boolean> {
    const { id, vaultId } = group;
    if (!(await this.#store.run((c) => c.changeGroup(vaultId, id, { parentId })))) return false;
    this.reveal({ vaultId, groupId: id });
    const place = this.nameOf({ vaultId, groupId: parentId });
    this.said.set(this.#i18n.t('group.moved', { name: group.name, place }));
    return true;
  }
  nameOf({ vaultId, groupId }: Target): string {
    return this.group(groupId)?.name ?? this.#store.vaultName(vaultId);
  }
}
