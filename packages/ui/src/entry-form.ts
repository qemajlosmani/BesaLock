import { NgTemplateOutlet } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
} from '@angular/core';
import {
  emptyContent,
  fieldValue,
  entryType,
  HIDDEN_FIELD,
  isHidden,
  hostOf,
  MAX_TEXT,
  strengthOf,
  withHidden,
  type EntryContent,
  type EntryField,
  type EntryType,
} from '@besalock/core';
import { Card } from './card.ts';
import { Dropdown } from './dropdown.ts';
import { ENTRY_ICONS } from './entry-list.ts';
import { Generator } from './generator.ts';
import { I18n } from './i18n.ts';
import { Icon } from './icon.ts';
import { readersText } from './readers.ts';
import { StrengthMeter } from './strength-meter.ts';
import { Tile } from './tile.ts';
import { Tip } from './tip.ts';
import { fieldLabel } from './labels.ts';

export interface VaultChoice {
  id: string;
  name: string;
  /** Names of everyone who can see what is inside. Left out where they are not known. */
  people?: readonly string[];
}
export interface GroupChoice {
  id: string;
  vaultId: string;
  path: readonly string[];
}
export interface EntryDraft {
  vaultId: string;
  content: EntryContent;
  /** Left out when the form did not ask for it. */
  favourite?: boolean;
}
/** Short fields that share a line where there is room. The others take the whole width. */
const SHORT: ReadonlySet<string> = new Set(['expires', 'cvc', 'pin']);

/** Creates and edits an entry. The values live only in this component until they are saved. */
@Component({
  selector: 'bl-entry-form',
  imports: [Card, Dropdown, Generator, Icon, NgTemplateOutlet, StrengthMeter, Tile, Tip],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'page',
    '(keydown.escape)': 'cancelled.emit()',
    '(keydown.control.enter)': 'submit($event)',
    '(keydown.meta.enter)': 'submit($event)',
  },
  styles: `
    // Grows with the text, and stays below the height of the window.
    .note {
      min-height: 20rem;
      max-height: 70vh;
      field-sizing: content;
      resize: vertical;
    }
  `,
  template: `
    <!-- One field of the entry, used in several boxes. -->
    <ng-template #fieldTemplate let-field>
      <div class="flex items-center justify-between gap-2">
        <label class="field-label" [for]="'bl-field-' + field.id">{{ label(field) }}</label>
        @if (field.id === 'password') {
          <button
            type="button"
            class="btn-text -mt-0.75 mb-px"
            [attr.aria-expanded]="generating()"
            (click)="generating.set(!generating())"
          >
            <bl-icon name="dice" [size]="16" />{{ i18n.t('entry.generate') }}
          </button>
        }
      </div>
      <div class="flex gap-1">
        <div class="field-box">
          <input
            class="input"
            autocomplete="off"
            spellcheck="false"
            [id]="'bl-field-' + field.id"
            [class.font-mono]="field.kind === 'secret' || field.kind === 'totp'"
            [type]="hidden(field) ? 'password' : 'text'"
            [value]="field.value"
            [attr.aria-describedby]="field.id === 'password' ? 'bl-password-state' : null"
            (input)="changeField(field.id, $any($event.target).value)"
          />
          @if (field.kind === 'secret' || field.kind === 'totp') {
            <button
              type="button"
              class="field-action"
              [blTip]="i18n.t(hidden(field) ? 'entry.show' : 'entry.hide', { name: label(field) })"
              [attr.aria-label]="
                i18n.t(hidden(field) ? 'entry.show' : 'entry.hide', { name: label(field) })
              "
              (click)="toggle(field.id)"
            >
              <bl-icon [name]="hidden(field) ? 'eye' : 'hidden'" />
            </button>
          }
        </div>
        @if (field.label !== undefined) {
          <button
            type="button"
            class="btn-icon"
            [blTip]="i18n.t('entry.field.remove')"
            [attr.aria-label]="i18n.t('entry.field.remove') + ': ' + field.label"
            (click)="removeField(field.id)"
          >
            <bl-icon name="close" />
          </button>
        }
      </div>
    </ng-template>
    <!-- When an entry is changed, its name is the title, in the field below. -->
    <ng-template #headingTemplate>
      @if (level() === 1) {
        <h1 [class]="existing() ? 'sr-only' : 'page-head-title'">{{ heading() }}</h1>
      } @else {
        <h2 [class]="existing() ? 'sr-only' : 'page-head-title'">{{ heading() }}</h2>
      }
    </ng-template>
    <ng-template #placeTemplate>
      <div class="@container">
        <div class="grid gap-4 @sm:grid-cols-2">
          <div>
            @if (!existing() && vaults().length > 1) {
              <label class="field-label" for="bl-vault">{{ i18n.t('entry.vault') }}</label>
              <bl-dropdown
                fieldId="bl-vault"
                [choices]="places()"
                [value]="vaultId()"
                (changed)="chooseVault($event)"
              />
            } @else {
              <p class="field-label">{{ i18n.t('entry.vault') }}</p>
              <p class="py-2 break-words">{{ chosenVault()?.name }}</p>
            }
          </div>
          @if (groupChoices().length > 1) {
            <div>
              <label class="field-label" for="bl-group">{{ i18n.t('field.group') }}</label>
              <bl-dropdown
                fieldId="bl-group"
                [choices]="groupChoices()"
                [value]="groupId()"
                (changed)="change({ groupId: $event || null })"
              />
            </div>
          }
        </div>
        @if (readers(); as text) {
          <p class="field-hint break-words">{{ text }}</p>
        }
      </div>
    </ng-template>
    <ng-template #notesTemplate>
      <label [class]="isNote() ? 'field-label' : 'sr-only'" for="bl-notes">{{
        i18n.t(isNote() ? 'note.text' : 'entry.notes')
      }}</label>
      <textarea
        #notesField
        id="bl-notes"
        class="input area"
        [class.note]="isNote()"
        [value]="draft().notes"
        [attr.aria-invalid]="tooLong()"
        aria-describedby="bl-notes-hint"
        (input)="change({ notes: $any($event.target).value })"
      ></textarea>
      <p id="bl-notes-hint" role="status" [class]="tooLong() ? 'field-error' : 'field-hint'">
        {{ notesHint() }}
      </p>
    </ng-template>

    <form #form novalidate (submit)="save($event)">
      @if (!existing()) {
        <fieldset class="mx-auto flex max-w-164 flex-wrap items-center gap-x-4 gap-y-3 px-4 pt-5">
          <legend class="sr-only">{{ i18n.t('entry.type') }}</legend>
          <ng-container [ngTemplateOutlet]="headingTemplate" />
          <div class="ml-auto flex flex-wrap gap-2">
            @for (type of types; track type) {
              <label class="tile-choice">
                <input
                  type="radio"
                  class="check radio sr-only!"
                  name="bl-type"
                  [value]="type"
                  [checked]="draft().type === type"
                  (change)="changeType(type)"
                />
                <bl-icon [name]="icons[type]" [size]="16" />{{ i18n.t(typeName(type)) }}
              </label>
            }
          </div>
        </fieldset>
      }
      @if (existing()) {
        <ng-container [ngTemplateOutlet]="headingTemplate" />
      }
      <div class="page-head stays">
        <div class="page-head-row">
          <!-- First in order, as in the view, but shown on the right. -->
          <div class="entry-actions">
            <button type="button" class="btn" (click)="cancelled.emit()">
              {{ i18n.t('app.cancel') }}
            </button>
            <button type="submit" class="btn btn-primary" [disabled]="busy()">
              <bl-icon name="save" />{{ i18n.t('app.save') }}
            </button>
          </div>
          <bl-tile class="-order-1" [name]="draft().title" [without]="icon()" [large]="true" />
          <div class="entry-name">
            <label class="sr-only" for="bl-title">{{ i18n.t('entry.title') }}</label>
            <input
              #titleField
              id="bl-title"
              class="input input-large"
              autocomplete="off"
              maxlength="1000"
              [placeholder]="i18n.t('entry.title')"
              [value]="draft().title"
              [attr.aria-invalid]="titleMissing()"
              [attr.aria-describedby]="titleMissing() ? 'bl-title-error' : null"
              (input)="change({ title: $any($event.target).value })"
            />
            @if (titleMissing()) {
              <p id="bl-title-error" class="field-error">{{ i18n.t('entry.title.missing') }}</p>
            }
          </div>
        </div>
        @if (error()) {
          <div class="mx-auto max-w-164 px-4 pb-3">
            <p class="notice notice-danger" role="alert">{{ error() }}</p>
          </div>
        }
      </div>
      <div class="page-body">
        @if (!existing()) {
          <ng-container [ngTemplateOutlet]="placeTemplate" />
        }
        <bl-card [level]="cardLevel()" [heading]="i18n.t(detailsName())" [flush]="true">
          <div class="@container divide-y divide-line">
            @for (row of fieldRows(); track row[0]?.id) {
              <div class="grid gap-4 px-4 py-3.5" [class]="row.length > 1 ? '@sm:grid-cols-3' : ''">
                @for (field of row; track field.id) {
                  <div class="min-w-0">
                    <ng-container
                      [ngTemplateOutlet]="fieldTemplate"
                      [ngTemplateOutletContext]="{ $implicit: field }"
                    />
                    @if (field.id === 'password') {
                      <div id="bl-password-state" role="status">
                        @if (field.value !== '') {
                          <bl-strength class="mt-2 block" [password]="field.value" />
                          @for (warning of passwordWarnings(); track warning) {
                            <p class="mt-1 text-sm text-warning">{{ warning }}</p>
                          }
                        }
                      </div>
                      @if (generating() && draft().type === 'login') {
                        <div class="mt-3 border-l-2 border-line pl-4">
                          <bl-generator [choosable]="true" (chosen)="useGenerated($event)" />
                        </div>
                      }
                    }
                  </div>
                }
              </div>
            }
            @if (draft().type === 'login') {
              <div class="px-4 py-3.5">
                <div class="flex items-center justify-between gap-2">
                  <label class="field-label" for="bl-url-0">{{ i18n.t('entry.url') }}</label>
                  <button
                    type="button"
                    class="btn-text -mt-0.75 mb-px"
                    (click)="change({ urls: [...draft().urls, ''] })"
                  >
                    <bl-icon name="plus" [size]="16" />{{ i18n.t('entry.url.add') }}
                  </button>
                </div>
                <div class="flex flex-col gap-2">
                  @for (url of draft().urls; track $index) {
                    <div class="flex gap-1">
                      @if ($index > 0) {
                        <label class="sr-only" [for]="'bl-url-' + $index">{{
                          i18n.t('entry.url')
                        }}</label>
                      }
                      <input
                        type="url"
                        class="input font-mono"
                        autocomplete="off"
                        placeholder="https://example.com"
                        aria-describedby="bl-url-hint"
                        [id]="'bl-url-' + $index"
                        [value]="url"
                        (input)="changeUrl($index, $any($event.target).value)"
                        (change)="suggestTitle(url)"
                      />
                      @if (draft().urls.length > 1 || url !== '') {
                        <button
                          type="button"
                          class="btn-icon"
                          [blTip]="i18n.t('entry.url.remove')"
                          [attr.aria-label]="i18n.t('entry.url.remove')"
                          (click)="removeUrl($index)"
                        >
                          <bl-icon name="close" />
                        </button>
                      }
                    </div>
                  }
                </div>
                <p id="bl-url-hint" class="field-hint">{{ i18n.t('entry.url.hint') }}</p>
              </div>
            }
            @if (isNote()) {
              <div class="px-4 py-3.5">
                <ng-container [ngTemplateOutlet]="notesTemplate" />
              </div>
              <div class="flex items-start gap-4 px-4 py-3.5">
                <div class="min-w-0 flex-1">
                  <label class="font-medium" for="bl-hide">{{ i18n.t('note.hide') }}</label>
                  <p id="bl-hide-hint" class="field-hint">{{ i18n.t('note.hide.hint') }}</p>
                </div>
                <input
                  #hide
                  id="bl-hide"
                  type="checkbox"
                  class="check switch mt-0.5"
                  aria-describedby="bl-hide-hint"
                  [checked]="noteHidden()"
                  (change)="setHidden(hide.checked)"
                />
              </div>
            }
          </div>
        </bl-card>
        @if (!isNote()) {
          <bl-card [level]="cardLevel()" [heading]="i18n.t('entry.notes')">
            <ng-container [ngTemplateOutlet]="notesTemplate" />
          </bl-card>
        }
        <bl-card
          [level]="cardLevel()"
          [heading]="i18n.t(existing() ? 'entry.section.place' : 'entry.section.order')"
          [flush]="true"
        >
          <div class="divide-y divide-line">
            @if (existing()) {
              <div class="px-4 py-3.5"><ng-container [ngTemplateOutlet]="placeTemplate" /></div>
            }
            <div class="px-4 py-3.5">
              <label class="field-label" for="bl-tags">{{ i18n.t('entry.tags') }}</label>
              <input
                id="bl-tags"
                class="input"
                autocomplete="off"
                aria-describedby="bl-tags-hint"
                [value]="tags()"
                (input)="tags.set($any($event.target).value)"
              />
              <p id="bl-tags-hint" class="field-hint">{{ i18n.t('entry.tags.hint') }}</p>
            </div>
            @if (favourite() !== null) {
              <div class="flex items-center gap-4 px-4 py-3.5">
                <label class="flex-1 font-medium" for="bl-favourite">{{
                  i18n.t('entry.favourite')
                }}</label>
                <input
                  #star
                  id="bl-favourite"
                  type="checkbox"
                  class="check switch"
                  [checked]="starred()"
                  (change)="starred.set(star.checked)"
                />
              </div>
            }
          </div>
        </bl-card>
        @if (totpField(); as field) {
          <bl-card
            [level]="cardLevel()"
            [heading]="i18n.t('entry.section.codes')"
            [foldable]="true"
            [(open)]="codesOpen"
          >
            <p id="bl-totp-text" class="mb-3 text-muted">{{ i18n.t('entry.totp.text') }}</p>
            <ng-container
              [ngTemplateOutlet]="fieldTemplate"
              [ngTemplateOutletContext]="{ $implicit: field }"
            />
          </bl-card>
        }
        @if (!isNote()) {
          <bl-card
            [level]="cardLevel()"
            [heading]="i18n.t('entry.section.more')"
            [foldable]="true"
            [flush]="true"
            [(open)]="moreOpen"
          >
            <div class="divide-y divide-line">
              @for (field of ownFields(); track field.id) {
                <div class="px-4 py-3.5">
                  <ng-container
                    [ngTemplateOutlet]="fieldTemplate"
                    [ngTemplateOutletContext]="{ $implicit: field }"
                  />
                </div>
              }
              <div class="px-4 py-3.5">
                @if (ownFields().length === 0) {
                  <p class="mb-3 text-muted">{{ i18n.t('entry.more.text') }}</p>
                }
                <div class="flex flex-wrap items-end gap-3">
                  <div class="min-w-40 flex-1">
                    <label class="field-label" for="bl-new-field">{{
                      i18n.t('entry.field.name')
                    }}</label>
                    <input
                      #name
                      id="bl-new-field"
                      class="input"
                      autocomplete="off"
                      (keydown.enter)="$event.preventDefault(); addField(name, secret.checked)"
                    />
                  </div>
                  <label class="choice min-h-9">
                    <input #secret type="checkbox" class="check" />{{
                      i18n.t('entry.field.secret')
                    }}
                  </label>
                  <button type="button" class="btn" (click)="addField(name, secret.checked)">
                    <bl-icon name="plus" />{{ i18n.t('entry.field.add') }}
                  </button>
                </div>
              </div>
            </div>
          </bl-card>
        }
      </div>
    </form>
  `,
})
export class EntryForm {
  protected readonly i18n = inject(I18n);
  readonly existing = input(false);
  readonly content = input.required<EntryContent>();
  readonly vaults = input.required<readonly VaultChoice[]>();
  readonly vault = input.required<string>();
  /** Groups of all vaults. Those of the chosen vault are offered. */
  readonly groups = input<readonly GroupChoice[]>([]);
  readonly busy = input(false);
  readonly error = input('');
  readonly level = input<1 | 2>(1);
  /** Null where favourites cannot be set. */
  readonly favourite = input<boolean | null>(null);
  /** All entries, to say when a password is used twice. They stay in this window. */
  readonly entries = input<readonly { id: string; content: EntryContent }[]>([]);
  readonly entryId = input<string | null>(null);
  readonly saved = output<EntryDraft>();
  readonly cancelled = output();

  private readonly titleField = viewChild.required<ElementRef<HTMLInputElement>>('titleField');
  private readonly form = viewChild.required<ElementRef<HTMLFormElement>>('form');
  private readonly notesField = viewChild.required<ElementRef<HTMLTextAreaElement>>('notesField');
  protected readonly types = entryType.options;
  protected readonly icons = ENTRY_ICONS;
  protected readonly places = computed(() =>
    this.vaults().map(({ id, name }) => ({ value: id, label: name })),
  );
  protected readonly draft = linkedSignal(() => this.content());
  /** Another suggestion, for example after a sync, never replaces the vault that is shown. */
  protected readonly vaultId = linkedSignal<{ content: EntryContent; vault: string }, string>({
    source: () => ({ content: this.content(), vault: this.vault() }),
    computation: ({ content, vault }, before) =>
      before?.source.content === content && this.vaults().some(({ id }) => id === before.value)
        ? before.value
        : vault,
  });
  protected readonly starred = linkedSignal(() => this.favourite() === true);
  protected readonly icon = computed(() => ENTRY_ICONS[this.draft().type]);
  protected readonly cardLevel = computed(() => (this.level() === 1 ? 2 : 3));
  protected readonly heading = computed(() => {
    if (this.existing()) return this.i18n.t('entry.edit.title', { name: this.content().title });
    return this.i18n.t(this.isNote() ? 'note.new' : 'entry.new');
  });
  protected readonly detailsName = computed(() => `entry.section.${this.draft().type}` as const);
  protected readonly chosenVault = computed(() =>
    this.vaults().find(({ id }) => id === this.vaultId()),
  );
  /** Who will see it, in words. */
  protected readonly readers = computed(() => readersText(this.i18n, this.chosenVault()?.people));
  protected readonly groupChoices = computed(() => [
    { value: '', label: this.i18n.t('move.top') },
    ...this.groups()
      .filter((group) => group.vaultId === this.vaultId())
      .map(({ id, path }) => ({ value: id, label: path.join(' / ') })),
  ]);
  /** A group that is gone counts as none. */
  protected readonly groupId = computed(() => {
    const id = this.draft().groupId ?? '';
    return this.groupChoices().some(({ value }) => value === id) ? id : '';
  });
  protected readonly tags = linkedSignal(() => this.content().tags.join(', '));
  /** Starts with the password generator open. */
  readonly generate = input(false);
  protected readonly generating = linkedSignal(() => this.generate());
  readonly #visible = signal<ReadonlySet<string>>(new Set());
  readonly #tried = signal(false);
  protected readonly titleMissing = computed(
    () => this.#tried() && this.draft().title.trim() === '',
  );
  protected readonly isNote = computed(() => this.draft().type === 'note');
  protected readonly noteHidden = computed(() => isHidden(this.draft()));
  protected readonly mainFields = computed(() =>
    this.draft().fields.filter(
      ({ id, kind, label }) => id !== HIDDEN_FIELD && kind !== 'totp' && label === undefined,
    ),
  );
  protected readonly fieldRows = computed(() => {
    const rows: EntryField[][] = [];
    for (const field of this.mainFields()) {
      const last = rows.at(-1);
      if (SHORT.has(field.id) && last?.every(({ id }) => SHORT.has(id))) last.push(field);
      else rows.push([field]);
    }
    return rows;
  });
  protected readonly totpField = computed(() =>
    this.draft().fields.find(({ kind, label }) => kind === 'totp' && label === undefined),
  );
  protected readonly ownFields = computed(() =>
    this.draft().fields.filter(({ label }) => label !== undefined),
  );
  /** Closed until they are needed, so that the usual fields stand out. */
  protected readonly codesOpen = linkedSignal(() =>
    this.content().fields.some(({ kind, value }) => kind === 'totp' && value !== ''),
  );
  protected readonly moreOpen = linkedSignal(() =>
    this.content().fields.some(({ label }) => label !== undefined),
  );
  protected readonly passwordWarnings = computed(() => {
    const password = fieldValue(this.draft(), 'password');
    if (password === '') return [];
    const others = this.entries().filter(
      ({ id, content }) =>
        id !== this.entryId() &&
        content.type === 'login' &&
        fieldValue(content, 'password') === password,
    ).length;
    return [
      ...(strengthOf(password) === 'weak' ? [this.i18n.t('entry.change.weak')] : []),
      ...(others > 0 ? [this.i18n.t('entry.password.reused', { n: others })] : []),
    ];
  });
  readonly #view = inject(ChangeDetectorRef);
  /**
   * Draws the fields before the event ends. Otherwise the old ones stay until the next frame, and
   * text that arrives in between, from a paste or a fast program, goes into a field that is removed.
   */
  #redraw(): void {
    this.#view.detectChanges();
  }
  /** What was typed for the other types, in case the person comes back to them. */
  readonly #kept = new Map<EntryType, EntryContent>();
  #suggested = '';
  protected readonly tooLong = computed(() => this.draft().notes.length > MAX_TEXT);
  /** Counts only near the limit, so that it does not change with every letter before. */
  protected readonly notesHint = computed(() => {
    const { length } = this.draft().notes;
    const numbers = { n: this.i18n.number(length), max: this.i18n.number(MAX_TEXT) };
    if (length > MAX_TEXT) return this.i18n.t('note.too-long', numbers);
    if (length > MAX_TEXT * 0.9) return this.i18n.t('note.count', numbers);
    return this.isNote() ? this.i18n.t('note.hint', numbers) : '';
  });
  /** True when closing the form would lose something. */
  readonly changed = computed(
    () =>
      this.draft() !== this.content() ||
      this.tags() !== this.content().tags.join(', ') ||
      this.starred() !== (this.favourite() === true),
  );

  constructor() {
    // With the generator open, the password is what the person came for.
    afterNextRender(() => {
      if (!this.generate()) this.titleField().nativeElement.focus({ preventScroll: true });
    });
  }

  protected submit(event: Event): void {
    event.preventDefault();
    if (!this.busy()) this.form().nativeElement.requestSubmit();
  }
  protected typeName(type: EntryType) {
    return `entry.type.${type}` as const;
  }
  /** Fills an empty title from the address. It never replaces what the person typed. */
  protected suggestTitle(url: string): void {
    const title = this.draft().title;
    if (this.existing() || (title !== '' && title !== this.#suggested)) return;
    const host = hostOf(url)?.replace(/^www\./, '');
    if (host === undefined) return;
    this.#suggested = host;
    this.change({ title: host });
    this.#redraw();
  }

  protected label(field: EntryField): string {
    if (field.kind === 'totp' && field.label === undefined) return this.i18n.t('field.totp.key');
    return fieldLabel(this.i18n, field);
  }
  protected hidden(field: EntryField): boolean {
    return (field.kind === 'secret' || field.kind === 'totp') && !this.#visible().has(field.id);
  }
  protected toggle(id: string): void {
    const visible = new Set(this.#visible());
    if (!visible.delete(id)) visible.add(id);
    this.#visible.set(visible);
  }
  protected change(change: Partial<EntryContent>): void {
    this.draft.update((draft) => ({ ...draft, ...change }));
  }
  protected changeType(type: EntryType): void {
    const { title, notes, groupId } = this.draft();
    this.#kept.set(this.draft().type, this.draft());
    const content = this.#kept.get(type) ?? emptyContent(type, Date.now());
    this.draft.set({ ...content, title, notes, groupId });
    this.#redraw();
  }
  protected setHidden(hidden: boolean): void {
    this.draft.update((draft) => withHidden(draft, hidden, Date.now()));
  }
  protected chooseVault(id: string): void {
    this.vaultId.set(id);
    this.change({ groupId: null });
  }
  protected changeField(id: string, value: string): void {
    const fields = this.draft().fields.map((f) => (f.id === id ? { ...f, value } : f));
    this.change({ fields });
  }
  protected removeField(id: string): void {
    this.change({ fields: this.draft().fields.filter((f) => f.id !== id) });
  }
  protected addField(name: HTMLInputElement, secret: boolean): void {
    const label = name.value.trim();
    if (label === '') {
      name.focus();
      return;
    }
    const field: EntryField = {
      id: crypto.randomUUID(),
      label,
      kind: secret ? 'secret' : 'text',
      value: '',
      changedAt: Date.now(),
    };
    this.change({ fields: [...this.draft().fields, field] });
    name.value = '';
  }
  protected changeUrl(index: number, value: string): void {
    this.change({ urls: this.draft().urls.map((url, i) => (i === index ? value : url)) });
  }
  protected removeUrl(index: number): void {
    this.change({ urls: this.draft().urls.filter((_, i) => i !== index) });
    this.#redraw();
  }
  protected useGenerated(password: string): void {
    this.changeField('password', password);
    this.generating.set(false);
    this.#redraw();
  }
  protected save(event: Event): void {
    event.preventDefault();
    this.#tried.set(true);
    if (this.titleMissing()) {
      this.titleField().nativeElement.focus();
      return;
    }
    // Nothing is cut off: the person decides what to shorten.
    if (this.tooLong()) {
      this.notesField().nativeElement.focus();
      return;
    }
    const tags = [
      ...new Set(
        this.tags()
          .split(',')
          .map((tag) => tag.trim())
          .filter(Boolean),
      ),
    ];
    const urls = this.draft()
      .urls.map((url) => url.trim())
      .filter(Boolean);
    this.saved.emit({
      vaultId: this.vaultId(),
      content: { ...this.draft(), title: this.draft().title.trim(), tags, urls },
      ...(this.favourite() === null ? {} : { favourite: this.starred() }),
    });
  }
}
