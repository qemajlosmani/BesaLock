import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  input,
  model,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type { EntryView } from '@besalock/client';
import { Dropdown, I18n } from '@besalock/ui';
import { Store } from './store.ts';
import type { Target } from './tree.ts';

/**
 * Sorts entries into another group. Moving to another vault is a step of its own, because it
 * changes who can read the entries.
 */
@Component({
  selector: 'bl-move-dialog',
  imports: [Dropdown],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<dialog
    #dialog
    class="dialog"
    aria-labelledby="bl-move-title"
    (cancel)="$event.preventDefault(); entries.set([])"
  >
    @if (entries().length > 0) {
      <form (submit)="$event.preventDefault(); move()">
        <h2 id="bl-move-title" class="mb-4 text-lg font-bold">
          {{
            changingVault()
              ? i18n.t('move.vault.title')
              : i18n.t('move.title', { n: entries().length })
          }}
        </h2>
        @if (changingVault()) {
          <label class="field-label" for="bl-move-vault">{{ i18n.t('move.vault') }}</label>
          <bl-dropdown
            class="mb-4"
            fieldId="bl-move-vault"
            [choices]="vaultChoices()"
            [value]="vaultId()"
            (changed)="target.set($event); groupId.set(null)"
          />
        }
        <label class="field-label" for="bl-move-group">{{ i18n.t('move.group') }}</label>
        <bl-dropdown
          class="mb-4"
          fieldId="bl-move-group"
          [choices]="groupChoices()"
          [value]="groupId() ?? ''"
          (changed)="groupId.set($event || null)"
        />
        @if (changingVault()) {
          <div class="notice mb-4" [class.notice-warning]="gains().length + loses().length > 0">
            @if (gains().length > 0) {
              <p class="font-semibold">{{ i18n.t('move.gains') }}</p>
              <p class="break-words">{{ gains().join(', ') }}</p>
            } @else {
              <p>{{ i18n.t('move.gains.none') }}</p>
            }
            @if (loses().length > 0) {
              <p class="mt-2 font-semibold">{{ i18n.t('move.loses') }}</p>
              <p class="break-words">{{ loses().join(', ') }}</p>
            }
          </div>
        } @else if (targets().length > 0) {
          <button type="button" class="mb-5 text-sm underline" (click)="changingVault.set(true)">
            {{ i18n.t('move.to-vault') }}
          </button>
        }
        @if (store.error()) {
          <p class="mb-4 notice notice-danger" role="alert">{{ store.error() }}</p>
        }
        <div class="flex justify-end gap-2">
          <button type="button" class="btn" (click)="entries.set([])">
            {{ i18n.t('app.cancel') }}
          </button>
          <button type="submit" class="btn btn-primary" [disabled]="store.busy()">
            {{ i18n.t(changingVault() ? 'move.confirm' : 'entry.move') }}
          </button>
        </div>
      </form>
    }
  </dialog>`,
})
export class MoveDialog {
  protected readonly i18n = inject(I18n);
  protected readonly store = inject(Store);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  /** Not empty: the dialog is open. */
  readonly entries = model.required<readonly EntryView[]>();
  /** Where the entries were dropped. Without it the dialog starts with the group they are in. */
  readonly preset = input<Target | null>(null);
  readonly moved = output();
  protected readonly changingVault = signal(false);
  protected readonly target = signal<string | null>(null);
  protected readonly groupId = signal<string | null>(null);
  readonly #sources = computed(() => new Set(this.entries().map((entry) => entry.vaultId)));
  protected readonly targets = computed(() =>
    this.store
      .writableVaults()
      .filter((vault) => this.#sources().size > 1 || !this.#sources().has(vault.id)),
  );
  protected readonly vaultId = computed(() =>
    this.changingVault()
      ? (this.target() ?? this.targets()[0]?.id ?? '')
      : (this.entries()[0]?.vaultId ?? ''),
  );
  protected readonly vaultChoices = computed(() =>
    this.targets().map(({ id, name }) => ({ value: id, label: name })),
  );
  protected readonly groupChoices = computed(() => [
    { value: '', label: this.i18n.t('move.top') },
    ...this.store
      .groups()
      .filter((group) => group.vaultId === this.vaultId())
      .map(({ id, path }) => ({ value: id, label: path.join(' / ') })),
  ]);
  readonly #before = computed(() => {
    const vaults = this.store.vaults().filter((vault) => this.#sources().has(vault.id));
    return new Set(vaults.flatMap((vault) => vault.members.map((member) => member.userId)));
  });
  readonly #after = computed(() => {
    const vault = this.store.vaults().find(({ id }) => id === this.vaultId());
    return new Set(vault?.members.map((member) => member.userId));
  });
  /** With entries of several vaults: everyone who does not see all of them yet. */
  protected readonly gains = computed(() => {
    const sources = this.store.vaults().filter((vault) => this.#sources().has(vault.id));
    return this.#names(
      [...this.#after()].filter(
        (id) => !sources.every((vault) => vault.members.some((member) => member.userId === id)),
      ),
    );
  });
  protected readonly loses = computed(() =>
    this.#names([...this.#before()].filter((id) => !this.#after().has(id))),
  );

  constructor() {
    effect(() => {
      const dialog = this.dialog().nativeElement;
      const [first] = this.entries();
      if (first === undefined) {
        dialog.close();
        return;
      }
      const preset = this.preset();
      const several = this.#sources().size > 1;
      this.changingVault.set(preset !== null || several);
      this.target.set(preset?.vaultId ?? null);
      this.groupId.set(preset ? preset.groupId : several ? null : first.groupId);
      if (!dialog.open) dialog.showModal();
    });
  }
  #names(ids: string[]): string[] {
    return ids.map((id) => this.store.personName(id));
  }
  protected async move(): Promise<void> {
    const [groupId, vaultId] = [this.groupId(), this.vaultId()];
    for (const from of this.#sources()) {
      const ids = this.entries()
        .filter((entry) => entry.vaultId === from)
        .map((entry) => entry.id);
      const done = await this.store.run((client) =>
        from === vaultId
          ? client.moveEntries(from, ids, groupId)
          : client.moveToVault(from, ids, { vaultId, groupId }),
      );
      if (done === null) return;
    }
    this.entries.set([]);
    this.moved.emit();
  }
}
