import {
  afterNextRender,
  afterRenderEffect,
  ApplicationRef,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { groupsBelow, MAX_GROUP_DEPTH, mayPlaceGroup, type GroupView } from '@besalock/client';
import { Dropdown, I18n, Icon, placeMenu, stepMenu } from '@besalock/ui';
import { Store } from './store.ts';
import { Tree, type GroupTask } from './tree.ts';

/** The menu of a group and the dialogs behind it: new, rename, move, delete. */
@Component({
  selector: 'bl-group-actions',
  imports: [Dropdown, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    .place {
      position: fixed;
      inset: auto;
      margin: 0;
    }
  `,
  template: `
    <div
      #menu
      id="bl-group-menu"
      popover
      tabindex="-1"
      class="menu place"
      (toggle)="placeMenu($event)"
      (keydown.arrowdown)="step($event, 1)"
      (keydown.arrowup)="step($event, -1)"
    >
      @if (tree.menu(); as group) {
        <!-- Only takes effect when the menu opens, which is what the attribute is made for. -->
        <!-- eslint-disable @angular-eslint/template/no-autofocus -->
        <button
          type="button"
          class="menu-item"
          autofocus
          [attr.aria-disabled]="group.depth >= deepest"
          (click)="
            group.depth < deepest && ask({ kind: 'create', vaultId: group.vaultId, parent: group })
          "
        >
          <bl-icon name="folder-plus" [size]="18" />{{ i18n.t('group.new.inside') }}
        </button>
        <!-- eslint-enable @angular-eslint/template/no-autofocus -->
        <button type="button" class="menu-item" (click)="ask({ kind: 'rename', group })">
          <bl-icon name="edit" [size]="18" />{{ i18n.t('group.rename') }}
        </button>
        <button type="button" class="menu-item" (click)="ask({ kind: 'move', group })">
          <bl-icon name="folder-move" [size]="18" />{{ i18n.t('group.move') }}
        </button>
        <button
          type="button"
          class="menu-item text-danger"
          (click)="ask({ kind: 'delete', group })"
        >
          <bl-icon name="trash" [size]="18" />{{ i18n.t('group.delete') }}
        </button>
      }
    </div>
    <dialog
      #dialog
      class="dialog"
      aria-labelledby="bl-group-title"
      (cancel)="$event.preventDefault(); tree.task.set(null)"
    >
      @if (tree.task(); as task) {
        <form novalidate (submit)="$event.preventDefault(); run(task)">
          <div class="mb-4 flex items-center gap-3">
            <span class="icon-tile"><bl-icon name="folder" [size]="20" /></span>
            <h2 id="bl-group-title" class="min-w-0 text-lg font-bold break-words">
              {{ title(task) }}
            </h2>
          </div>
          @if (task.kind === 'create' || task.kind === 'rename') {
            <label class="field-label" for="bl-group-name">{{ i18n.t('group.name') }}</label>
            <input
              #name
              id="bl-group-name"
              class="input"
              maxlength="100"
              autocomplete="off"
              [value]="task.kind === 'rename' ? task.group.name : ''"
              [attr.aria-invalid]="missing()"
              [attr.aria-describedby]="missing() ? 'bl-group-error' : 'bl-group-hint'"
              (input)="missing.set(false)"
            />
            @if (missing()) {
              <p id="bl-group-error" class="field-error">{{ i18n.t('group.name.missing') }}</p>
            }
            <p id="bl-group-hint" class="field-hint mb-4 break-words">
              @if (task.kind === 'create') {
                {{ i18n.t('group.place', { place: way(task.vaultId, task.parent) }) }}
              } @else if (task.group.earlierNames.length > 0) {
                {{ i18n.t('group.earlier', { names: task.group.earlierNames.join(', ') }) }}
              }
            </p>
          } @else if (task.kind === 'move') {
            <label class="field-label" for="bl-group-parent">{{ i18n.t('group.into') }}</label>
            <bl-dropdown
              class="mb-4"
              fieldId="bl-group-parent"
              [choices]="parents()"
              [value]="parentId()"
              (changed)="parentId.set($event)"
            />
          } @else {
            @if (inside().entries + inside().groups > 0) {
              <fieldset class="mb-4 flex flex-col gap-3">
                <legend class="mb-3">
                  {{
                    i18n.t('group.delete.inside', {
                      entries: inside().entries,
                      groups: inside().groups,
                    })
                  }}
                </legend>
                <label class="choice">
                  <input
                    type="radio"
                    class="check radio"
                    name="content"
                    [checked]="!withContent()"
                    (change)="withContent.set(false)"
                  />
                  {{ i18n.t('group.delete.keep', { place: above(task.group) }) }}
                </label>
                <label class="choice">
                  <input
                    type="radio"
                    class="check radio"
                    name="content"
                    [checked]="withContent()"
                    (change)="withContent.set(true)"
                  />
                  {{ i18n.t('group.delete.all') }}
                </label>
              </fieldset>
              @if (withContent()) {
                <p class="notice notice-danger mb-4" role="alert">
                  {{ i18n.t('group.delete.warning', { n: inside().entries }) }}
                </p>
              }
            } @else {
              <p class="mb-4">{{ i18n.t('group.delete.empty') }}</p>
            }
          }
          @if (store.error()) {
            <p class="mb-4 notice notice-danger" role="alert">{{ store.error() }}</p>
          }
          <div class="flex justify-end gap-2">
            <button type="button" class="btn" (click)="tree.task.set(null)">
              {{ i18n.t('app.cancel') }}
            </button>
            <button
              type="submit"
              class="btn"
              [class]="task.kind === 'delete' ? 'btn-danger-solid' : 'btn-primary'"
              [disabled]="store.busy()"
            >
              {{ action(task) }}
            </button>
          </div>
        </form>
      }
    </dialog>
  `,
})
export class GroupActions {
  protected readonly i18n = inject(I18n);
  protected readonly store = inject(Store);
  protected readonly tree = inject(Tree);
  private readonly menu = viewChild.required<ElementRef<HTMLElement>>('menu');
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly name = viewChild<ElementRef<HTMLInputElement>>('name');
  readonly #app = inject(ApplicationRef);
  readonly #injector = inject(Injector);
  protected readonly deepest = MAX_GROUP_DEPTH;
  protected readonly missing = signal(false);
  protected readonly parentId = signal('');
  protected readonly withContent = signal(false);
  readonly #group = computed(() => {
    const task = this.tree.task();
    return task === null || task.kind === 'create' ? null : task.group;
  });
  readonly #inVault = computed(() =>
    this.store.groups().filter((group) => group.vaultId === this.#group()?.vaultId),
  );
  protected readonly parents = computed(() => {
    const id = this.#group()?.id ?? null;
    const places = this.#inVault().filter((group) => mayPlaceGroup(this.#inVault(), id, group.id));
    return [
      { value: '', label: this.i18n.t('move.top') },
      ...places.map((group) => ({ value: group.id, label: group.path.join(' / ') })),
    ];
  });
  protected readonly inside = computed(() => {
    const below = groupsBelow(this.#inVault(), this.#group()?.id ?? '');
    const entries = this.store.entries().filter(({ groupId }) => groupId && below.has(groupId));
    return { entries: entries.length, groups: below.size - 1 };
  });

  constructor() {
    // After the content was drawn, so that the focus finds the first field.
    afterRenderEffect(() => {
      const dialog = this.dialog().nativeElement;
      if (this.tree.task() === null) dialog.close();
      else if (!dialog.open) {
        dialog.showModal();
        untracked(this.name)?.nativeElement.select();
      }
    });
  }

  /** Beside the button that opened it, and always inside the window. */
  protected placeMenu(event: Event): void {
    if ((event as ToggleEvent).newState !== 'open') return;
    const menu = this.menu().nativeElement;
    placeMenu(menu, this.tree.opener ?? menu, 'left');
  }
  protected step(event: Event, by: number): void {
    stepMenu(this.menu().nativeElement, event, by);
  }
  protected ask(task: GroupTask): void {
    // Closed first, so that the dialog gives the focus back to the button of the group.
    this.menu().nativeElement.hidePopover?.();
    this.open(task);
  }
  open(task: GroupTask): void {
    this.store.clearError();
    this.missing.set(false);
    this.withContent.set(false);
    this.parentId.set(task.kind === 'create' ? '' : (task.group.parentId ?? ''));
    this.tree.task.set(task);
    // At once, so that nothing typed right after the click gets lost.
    this.#app.tick();
  }

  protected title(task: GroupTask): string {
    if (task.kind === 'create') return this.i18n.t('group.new');
    return this.i18n.t(`group.${task.kind}.title`, { name: task.group.name });
  }
  protected action(task: GroupTask): string {
    if (task.kind === 'create') return this.i18n.t('group.create');
    if (task.kind === 'rename') return this.i18n.t('app.save');
    if (task.kind === 'move') return this.i18n.t('entry.move');
    return this.i18n.t(this.withContent() ? 'group.delete.all.short' : 'group.delete');
  }
  protected way(vaultId: string, parent: GroupView | null): string {
    return [this.store.vaultName(vaultId), ...(parent?.path ?? [])].join(' / ');
  }
  protected above({ vaultId, parentId }: GroupView): string {
    return this.tree.nameOf({ vaultId, groupId: parentId });
  }

  protected async run(task: GroupTask): Promise<void> {
    if (await this.#run(task)) this.tree.task.set(null);
  }
  async #run(task: GroupTask): Promise<boolean> {
    const name = this.name()?.nativeElement.value.trim() ?? '';
    if ((task.kind === 'create' || task.kind === 'rename') && name === '') {
      this.missing.set(true);
      this.name()?.nativeElement.focus();
      return false;
    }
    if (task.kind === 'create') {
      const { vaultId, parent } = task;
      const made = await this.store.run((c) => c.createGroup(vaultId, name, parent?.id ?? null));
      if (made === null) return false;
      this.tree.said.set(this.i18n.t('group.created', { name }));
      await this.tree.show({ vaultId, groupId: made.value });
      return true;
    }
    const { group } = task;
    const { id, vaultId, parentId } = group;
    if (task.kind === 'rename')
      return (await this.store.run((c) => c.changeGroup(vaultId, id, { name }))) !== null;
    if (task.kind === 'move') return this.tree.moveGroup(group, this.parentId() || null);
    const gone = groupsBelow(this.#inVault(), id);
    const withContent = this.withContent();
    if ((await this.store.run((c) => c.deleteGroup(vaultId, id, withContent))) === null)
      return false;
    this.tree.said.set(this.i18n.t('group.deleted', { name: group.name }));
    const shown = this.tree.place().group;
    if (shown === id || (withContent && gone.has(shown ?? '')))
      await this.tree.show({ vaultId, groupId: parentId });
    // The button that had the focus is gone.
    const chosen = () => {
      document.querySelector<HTMLElement>('#bl-menu a[aria-current]')?.focus();
    };
    afterNextRender(chosen, { injector: this.#injector });
    return true;
  }
}
