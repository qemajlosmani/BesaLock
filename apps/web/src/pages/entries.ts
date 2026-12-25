import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import {
  emptyContent,
  groupsBelow,
  replacedMeanwhile,
  type EntryContent,
  type EntryView,
} from '@besalock/client';
import {
  Confirm,
  Dropdown,
  Empty,
  EntryDetail,
  EntryForm,
  EntryList,
  I18n,
  Icon,
  readersText,
  type EntryDraft,
  type MessageKey,
  Tip,
} from '@besalock/ui';
import { Layout } from '../layout.ts';
import { MoveDialog } from '../move-dialog.ts';
import { Preferences } from '../preferences.ts';
import { openWebsite } from '../open-website.ts';
import { Store } from '../store.ts';
import { Tree, type Target } from '../tree.ts';

@Component({
  selector: 'bl-entries',
  imports: [Dropdown, Empty, EntryDetail, EntryForm, EntryList, Icon, MoveDialog, Tip],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block h-full', '(window:beforeunload)': 'beforeUnload($event)' },
  styles: `
    $list-width: 21.25rem;
    $narrow: 60rem;
    .columns {
      display: grid;
      grid-template-columns: $list-width minmax(0, 1fr);
      height: 100%;
    }
    @media (max-width: $narrow) {
      // One column at a time: the list, or the entry with a way back.
      .columns {
        grid-template-columns: minmax(0, 1fr);
      }
      .columns.has-detail .list,
      .columns:not(.has-detail) .detail {
        display: none;
      }
    }
    @media (min-width: $narrow) {
      .back {
        display: none;
      }
    }
  `,
  template: `
    <div class="columns" [class.has-detail]="selected() || editing()">
      <section class="list flex min-h-0 flex-col border-r border-line">
        <header class="flex min-h-14 items-center gap-1 px-3 pt-2">
          @if (vault()) {
            <button
              type="button"
              class="back btn-icon"
              [attr.aria-label]="i18n.t('nav.back-menu')"
              (click)="layout.overview.set(true)"
            >
              <bl-icon name="back" />
            </button>
          }
          <div class="min-w-0 flex-1 px-1">
            @if (above(); as path) {
              <p class="truncate text-xs text-muted">{{ path }}</p>
            }
            <h1 class="truncate text-lg font-bold">{{ heading() }}</h1>
          </div>
          @if (listed().length > 0 && !editing()) {
            <button
              type="button"
              class="btn btn-ghost px-2.5"
              [attr.aria-pressed]="selecting()"
              (click)="select(!selecting())"
            >
              {{ i18n.t(selecting() ? 'entries.select.done' : 'entries.select') }}
            </button>
          }
          @if (canCreate() && !selecting()) {
            <button
              type="button"
              class="btn px-3"
              [attr.aria-label]="i18n.t(view() === 'notes' ? 'note.new' : 'entries.new')"
              (click)="create()"
            >
              <bl-icon name="plus" [size]="18" />{{ i18n.t('entries.new.short') }}
            </button>
          }
        </header>
        @if (inside().size > 1) {
          <label class="choice px-4 pt-1 pb-2">
            <input
              #subgroups
              type="checkbox"
              class="check switch"
              [checked]="preferences.subgroups()"
              (change)="preferences.setSubgroups(subgroups.checked)"
            />
            {{ i18n.t('group.subgroups') }}
          </label>
        }
        @if (view() === 'review') {
          <div class="px-3 pt-1 pb-2">
            <label class="field-label" for="bl-reason">{{ i18n.t('review.reason') }}</label>
            <bl-dropdown
              fieldId="bl-reason"
              [choices]="reasons()"
              [value]="kind() ?? ''"
              (changed)="choose($event)"
            />
          </div>
        }
        <bl-entry-list
          #list
          class="flex-1"
          [entries]="listed()"
          [toReview]="view() === 'review' ? none : store.toReview()"
          [lines]="lines()"
          [places]="badges()"
          [emptyIcon]="view() === 'notes' ? 'note' : 'key'"
          [leaked]="store.leaked()"
          [empty]="emptyText()"
          [selecting]="selecting()"
          [(picked)]="picked"
          [selected]="marked()"
          [label]="heading()"
          [movable]="store.online() && !store.busy() && !editing()"
          (lifted)="lift($event)"
          (chosen)="open($event)"
        />
        @if (selecting()) {
          <div class="border-t border-line p-3">
            <p class="mb-2 flex items-center justify-between text-sm">
              <span role="status">{{
                i18n.t('entries.select.count', { n: chosen().length })
              }}</span>
              <button type="button" class="underline" (click)="pickAll(list.found())">
                {{ i18n.t('entries.select.all') }}
              </button>
            </p>
            <div class="flex gap-2">
              <button
                type="button"
                class="btn flex-1"
                [disabled]="chosen().length === 0 || store.busy() || !store.online()"
                (click)="mark(chosen(), !allFavourites())"
              >
                {{ i18n.t(allFavourites() ? 'entry.favourite.remove' : 'entry.favourite.add') }}
              </button>
              <button
                type="button"
                class="btn-icon"
                [blTip]="i18n.t('entry.move')"
                [attr.aria-label]="i18n.t('entry.move')"
                [disabled]="!canChange()"
                (click)="moving.set(chosen())"
              >
                <bl-icon name="folder-move" />
              </button>
              <button
                type="button"
                class="btn-icon"
                [blTip]="i18n.t('entry.delete')"
                [attr.aria-label]="i18n.t('entry.delete')"
                [disabled]="!canChange()"
                (click)="removeAll()"
              >
                <bl-icon name="trash" />
              </button>
            </div>
          </div>
        }
      </section>
      <section #detail class="detail min-h-0 overflow-y-auto">
        @if (store.error() && !editing()) {
          <p class="m-4 notice notice-danger" role="alert">{{ store.error() }}</p>
        }
        @if (editing(); as draft) {
          <bl-entry-form
            [existing]="draft.id !== null"
            [generate]="replacing()"
            [content]="draft.content"
            [entryId]="draft.id"
            [entries]="store.entries()"
            [favourite]="draft.favourite ?? false"
            [error]="store.error()"
            [vaults]="places()"
            [vault]="draft.vaultId"
            [groups]="store.groups()"
            [busy]="store.busy() || !store.online()"
            (saved)="save($event)"
            (cancelled)="back()"
          />
        } @else if (selected(); as entry) {
          <bl-entry-detail
            [content]="entry.content"
            [editable]="entry.editable && store.online()"
            [vaultName]="place(entry)"
            [problems]="problems(entry)"
            [leaks]="entry.leaks"
            [changeable]="entry.editable && store.online()"
            [groupNames]="groupNames()"
            (edit)="edit(entry)"
            (forget)="forget(entry, $event)"
            (replace)="replace(entry)"
            (remove)="remove()"
            [readers]="readers(entry)"
            [back]="layout.narrow()"
            (left)="back()"
          >
            @if (joined() === entry.id) {
              <p message class="notice" role="status">{{ i18n.t('entry.joined') }}</p>
            }
            <button
              type="button"
              class="btn-icon"
              [class.text-warning]="entry.favourite"
              [blTip]="i18n.t(entry.favourite ? 'entry.favourite.remove' : 'entry.favourite.add')"
              [attr.aria-label]="
                i18n.t(entry.favourite ? 'entry.favourite.remove' : 'entry.favourite.add')
              "
              [disabled]="store.busy() || !store.online()"
              (click)="mark([entry], !entry.favourite)"
            >
              <bl-icon [name]="entry.favourite ? 'starred' : 'star'" />
            </button>
            <button menu type="button" class="menu-item" (click)="moving.set([entry])">
              <bl-icon name="folder-move" [size]="18" />{{ i18n.t('entry.move') }}
            </button>
          </bl-entry-detail>
        } @else {
          <bl-empty
            class="mt-20"
            [icon]="view() === 'notes' ? 'note' : 'key'"
            [heading]="i18n.t('entries.choose.title')"
            [text]="i18n.t('entries.choose')"
          />
        }
      </section>
    </div>
    <bl-move-dialog
      [entries]="moving()"
      (entriesChange)="moving.set($event); target.set(null)"
      [preset]="target()"
      (moved)="select(false)"
    />
  `,
})
export class Entries {
  protected readonly i18n = inject(I18n);
  protected readonly store = inject(Store);
  protected readonly layout = inject(Layout);
  protected readonly preferences = inject(Preferences);
  readonly #tree = inject(Tree);
  readonly #confirm = inject(Confirm);
  readonly #router = inject(Router);
  /** From the address, see app.routes.ts. */
  readonly vault = input<string>();
  readonly group = input<string>();
  readonly view = input<string>();
  readonly entry = input<string>();
  /** Shows only one reason in the password review. */
  readonly kind = input<string>();
  private readonly form = viewChild(EntryForm);
  private readonly detail = viewChild.required<ElementRef<HTMLElement>>('detail');
  protected readonly replacing = signal(false);
  /** The entry that somebody else changed while it was being edited here. */
  protected readonly joined = signal<string | null>(null);
  protected readonly none: ReadonlySet<string> = new Set();
  protected readonly editing = signal<(EntryDraft & { id: string | null }) | null>(null);

  protected readonly selecting = signal(false);
  protected readonly picked = signal<ReadonlySet<string>>(new Set());
  protected readonly moving = signal<readonly EntryView[]>([]);
  protected readonly target = signal<Target | null>(null);

  /** Undefined when the group is gone: then its vault is shown. */
  readonly #chosenGroup = computed(() => this.#tree.group(this.group()));
  /** The chosen group and those inside it. */
  protected readonly inside = computed(() => {
    const group = this.#chosenGroup();
    return group === undefined ? new Set<string>() : groupsBelow(this.store.groups(), group.id);
  });
  protected readonly above = computed(() => {
    const group = this.#chosenGroup();
    if (group === undefined) return '';
    return [this.store.vaultName(group.vaultId), ...group.path.slice(0, -1)].join(' / ');
  });

  protected readonly listed = computed(() => {
    const [vault, view] = [this.vault(), this.view()];
    const entries = this.store.entries();
    if (view === 'favourites') return entries.filter((entry) => entry.favourite);
    if (view === 'notes') return entries.filter((entry) => entry.content.type === 'note');
    if (view === 'review') return entries.filter((entry) => this.#why().has(entry.id));
    const group = this.#chosenGroup();
    if (group !== undefined) {
      const shown = this.preferences.subgroups() ? this.inside() : new Set([group.id]);
      return entries.filter(({ groupId }) => groupId !== null && shown.has(groupId));
    }
    return entries.filter((entry) => vault === undefined || entry.vaultId === vault);
  });
  /** Why each password is in the review, in words. */
  readonly #why = computed<ReadonlyMap<string, string>>(() => {
    const { leaked, weak, reused, old } = this.store.report();
    const kind = this.kind();
    const all = {
      leaked: new Map(leaked.map(({ id }) => [id, this.i18n.t('security.leaked')])),
      weak: new Map(weak.map((id) => [id, this.i18n.t('security.weak')])),
      reused: new Map(
        reused.flatMap((ids) =>
          ids.map((id) => [id, this.i18n.t('review.reused', { n: ids.length })] as const),
        ),
      ),
      old: new Map(old.map((id) => [id, this.i18n.t('security.old')])),
    };
    // Age alone is no reason, so it is shown only when asked for.
    const chosen =
      kind !== undefined && Object.hasOwn(all, kind) ? all[kind as keyof typeof all] : null;
    const shown = chosen ?? new Map([...all.leaked, ...all.weak, ...all.reused]);
    return new Map(
      [...shown.keys()].map((id) => [
        id,
        Object.values(all)
          .flatMap((reasons) => reasons.get(id) ?? [])
          .join(', '),
      ]),
    );
  });
  protected readonly reasons = computed(() => [
    { value: '', label: this.i18n.t('review.all') },
    ...(['leaked', 'weak', 'reused', 'old'] as const).map((value) => ({
      value,
      label: this.i18n.t(`security.${value}`),
    })),
  ]);
  protected readonly lines = computed(() => {
    if (this.view() === 'review') return this.#why();
    if (this.view() !== 'notes') return undefined;
    return new Map(this.listed().map((entry) => [entry.id, this.place(entry)]));
  });
  /** Names the vault where a list shows more than one. */
  protected readonly badges = computed(() => {
    if (this.vault() !== undefined || this.view() === 'notes') return undefined;
    if (this.store.vaults().length < 2) return undefined;
    return new Map(this.listed().map(({ id, vaultId }) => [id, this.store.vaultName(vaultId)]));
  });
  /** Only what is still there: an entry can disappear while it is picked. */
  protected readonly chosen = computed(() =>
    this.listed().filter((entry) => this.picked().has(entry.id)),
  );
  protected readonly allFavourites = computed(
    () => this.chosen().length > 0 && this.chosen().every((entry) => entry.favourite),
  );
  protected readonly canChange = computed(
    () =>
      this.chosen().length > 0 &&
      this.chosen().every((entry) => entry.editable) &&
      this.store.online() &&
      !this.store.busy(),
  );
  protected readonly emptyText = computed((): MessageKey => {
    const view = this.view();
    if (view === 'favourites' || view === 'review' || view === 'notes')
      return `entries.empty.${view}`;
    return this.#chosenGroup() === undefined ? 'entries.empty' : 'entries.empty.group';
  });
  protected readonly groupNames = computed(
    () => new Map(this.store.groups().map((group) => [group.id, group.path.join(' / ')])),
  );
  protected readonly selected = computed(() =>
    this.store.entries().find((e) => e.id === this.entry()),
  );
  /** A new entry is not in the list yet, so nothing is marked there. */
  protected readonly marked = computed(() => {
    const editing = this.editing();
    return editing === null ? (this.selected()?.id ?? null) : editing.id;
  });
  protected readonly heading = computed(() => {
    const [vault, view] = [this.vault(), this.view()];
    if (view === 'favourites' || view === 'review' || view === 'notes')
      return this.i18n.t(`nav.${view}`);
    const group = this.#chosenGroup();
    if (group !== undefined) return group.name;
    return vault === undefined ? this.i18n.t('nav.entries') : this.store.vaultName(vault);
  });
  readonly #target = computed(() => {
    const writable = this.store.writableVaults();
    const vault = this.vault();
    return vault === undefined ? writable[0] : writable.find((v) => v.id === vault);
  });
  protected readonly canCreate = computed(
    () => this.#target() !== undefined && this.store.online(),
  );

  constructor() {
    // The form and every entry start at the top.
    afterRenderEffect(() => {
      this.editing();
      this.entry();
      this.detail().nativeElement.scrollTop = 0;
    });
    // Another list was chosen: what was picked there is not meant any more.
    effect(() => {
      this.vault();
      this.group();
      this.view();
      untracked(() => {
        this.select(false);
      });
    });
    // Dropped on another vault: ask before others gain access.
    effect(() => {
      const asked = this.#tree.asked();
      if (asked === null) return;
      this.target.set(asked.target);
      this.moving.set(asked.entries);
      this.#tree.asked.set(null);
    });
    // Another list or entry was chosen in the menu: leave the form.
    effect(() => {
      this.vault();
      this.group();
      this.view();
      this.entry();
      this.joined.set(null);
      untracked(() => {
        this.editing.set(null);
        this.store.clearError();
      });
    });
  }

  /** The website for the change there, and the form with the generator for the new password. */
  protected replace(entry: EntryView): void {
    openWebsite(entry.content);
    this.#edit(entry, true);
  }
  #edit({ id, vaultId, content, favourite }: EntryView, replacing: boolean): void {
    this.replacing.set(replacing);
    this.editing.set({ id, vaultId, content, favourite });
  }
  protected edit(entry: EntryView): void {
    this.#edit(entry, false);
  }
  protected readonly places = computed(() =>
    this.store.writableVaults().map(({ id, name }) => ({ id, name, people: this.#members(id) })),
  );
  #members(vaultId: string): string[] {
    const vault = this.store.vaults().find(({ id }) => id === vaultId);
    return vault?.members.map(({ userId }) => this.store.personName(userId)) ?? [];
  }
  protected readers({ vaultId }: EntryView): string {
    return readersText(this.i18n, this.#members(vaultId));
  }
  protected place(entry: EntryView): string {
    const group = entry.groupId === null ? undefined : this.groupNames().get(entry.groupId);
    return [this.store.vaultName(entry.vaultId), group].filter(Boolean).join(' / ');
  }
  protected problems({ id }: EntryView): string[] {
    const { weak, reused } = this.store.report();
    const shared = reused.find((ids) => ids.includes(id));
    return [
      ...(weak.includes(id) ? [this.i18n.t('entry.change.weak')] : []),
      ...(shared ? [this.i18n.t('entry.change.reused', { n: shared.length })] : []),
    ];
  }
  /** Dragging one of the picked entries takes all of them along. */
  protected lift(id: string | null): void {
    const chosen = this.chosen();
    const entries = chosen.some((entry) => entry.id === id)
      ? chosen
      : this.listed().filter((entry) => entry.id === id);
    const movable = entries.length > 0 && entries.every((entry) => entry.editable);
    this.#tree.dragged.set(movable ? { kind: 'entries', entries } : null);
  }
  protected select(on: boolean): void {
    this.selecting.set(on);
    this.picked.set(new Set());
  }
  protected pickAll(entries: readonly { id: string }[]): void {
    this.picked.set(new Set(entries.map((entry) => entry.id)));
  }
  protected async mark(entries: readonly EntryView[], favourite: boolean): Promise<void> {
    const ids = entries.map((entry) => entry.id);
    if ((await this.store.run((c) => c.setFavourite(ids, favourite))) && this.selecting())
      this.select(false);
  }
  protected async removeAll(): Promise<void> {
    const entries = this.chosen();
    const question = this.i18n.t('entries.delete.confirm', { n: entries.length });
    if (!(await this.#confirm.ask(question, this.i18n.t('entry.delete')))) return;
    for (const vaultId of new Set(entries.map((entry) => entry.vaultId))) {
      const ids = entries.filter((entry) => entry.vaultId === vaultId).map((entry) => entry.id);
      if (!(await this.store.run((c) => c.deleteEntries(vaultId, ids)))) return;
    }
    this.select(false);
  }

  /** Also used by the route guard in app.routes.ts. */
  async mayLeave(): Promise<boolean> {
    if (this.editing() === null || this.form()?.changed() !== true) return true;
    return this.#confirm.ask(this.i18n.t('entry.unsaved'), this.i18n.t('entry.discard'));
  }
  protected async open(id: string | null): Promise<void> {
    if (this.editing() !== null && !(await this.mayLeave())) return;
    this.editing.set(null);
    await this.#router.navigate([], {
      queryParams: { entry: id },
      queryParamsHandling: 'merge',
    });
  }
  protected async create(): Promise<void> {
    const vault = this.#target();
    if (vault === undefined || !(await this.mayLeave())) return;
    const groupId = this.#chosenGroup()?.id ?? null;
    const type = this.view() === 'notes' ? 'note' : 'login';
    const content = { ...emptyContent(type, Date.now()), groupId };
    this.replacing.set(false);
    this.editing.set({ id: null, vaultId: vault.id, content });
  }
  protected async back(): Promise<void> {
    if (this.editing() === null) return this.open(null);
    if (await this.mayLeave()) this.editing.set(null);
  }
  protected async save(draft: EntryDraft): Promise<void> {
    const editing = this.editing();
    const existing =
      editing === null || editing.id === null ? null : { id: editing.id, base: editing.content };
    const saved = await this.store.run((c) => c.saveEntry(draft.vaultId, existing, draft.content));
    // A new form may have been opened while the old one was being saved.
    if (saved === null || this.editing() !== editing) return;
    const favourite = draft.favourite ?? false;
    if (favourite !== (editing?.favourite ?? false))
      await this.store.run((c) => c.setFavourite([saved.value], favourite));
    if (this.editing() !== editing) return;
    this.editing.set(null);
    this.joined.set(this.#changedMeanwhile(existing, saved.value) ? saved.value : null);
    await this.open(saved.value);
  }
  #changedMeanwhile(existing: { base: EntryContent } | null, id: string): boolean {
    const now = this.store.entries().find((entry) => entry.id === id)?.content;
    return (
      existing !== null && now !== undefined && replacedMeanwhile(existing.base, now).length > 0
    );
  }
  protected beforeUnload(event: Event): void {
    if (this.form()?.changed() === true) event.preventDefault();
  }
  protected async choose(kind: string): Promise<void> {
    await this.#router.navigate([], {
      queryParams: { kind: kind || null, entry: null },
      queryParamsHandling: 'merge',
    });
  }
  protected async forget(
    entry: EntryView,
    item: EntryContent['history'][number] | null,
  ): Promise<void> {
    const question =
      item === null
        ? this.i18n.t('entry.history.confirm-all', { name: entry.content.title })
        : this.i18n.t('entry.history.confirm');
    if (!(await this.#confirm.ask(question, this.i18n.t('entry.delete')))) return;
    await this.store.run((c) => c.deleteEarlierValues(entry.vaultId, entry.id, item));
    // It pointed to a value that may be gone now.
    this.joined.set(null);
  }
  protected async remove(): Promise<void> {
    const entry = this.selected();
    if (entry === undefined) return;
    const question = this.i18n.t('entry.delete.confirm', { name: entry.content.title });
    if (!(await this.#confirm.ask(question, this.i18n.t('entry.delete')))) return;
    if (await this.store.run((c) => c.deleteEntry(entry.vaultId, entry.id))) await this.open(null);
  }
}
