import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  signal,
} from '@angular/core';
import { HIDDEN_FIELD, hostOf, isHidden, type EntryContent } from '@besalock/core';
import { Card } from './card.ts';
import { Clipboard } from './clipboard.ts';
import { I18n } from './i18n.ts';
import { Icon } from './icon.ts';
import { MenuButton } from './menu-button.ts';
import { PageHead } from './page-head.ts';
import { Tip } from './tip.ts';
import { fieldLabel } from './labels.ts';
import { LinkedText } from './linked-text.ts';
import { TotpRow } from './totp-row.ts';
import { ValueRow } from './value-row.ts';

/** An address that can be opened. Never a javascript: or data: one. */
export const websiteOf = (text: string): string | null =>
  hostOf(text) === undefined ? null : text.includes('://') ? text : `https://${text}`;

@Component({
  selector: 'bl-entry-detail',
  imports: [Card, Icon, LinkedText, MenuButton, PageHead, TotpRow, ValueRow, Tip],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'page' },
  template: `
    <bl-page-head
      [level]="2"
      [tile]="true"
      [heading]="content().title"
      [text]="kindAndVault()"
      [back]="back()"
      (left)="left.emit()"
    >
      <ng-content />
      @if (editable()) {
        <button type="button" class="btn btn-primary" (click)="edit.emit()">
          <bl-icon name="edit" />{{ i18n.t('entry.edit') }}
        </button>
        <bl-menu-button [label]="i18n.t('entry.actions')">
          <ng-content select="[menu]" />
          <button type="button" class="menu-item text-danger" (click)="remove.emit()">
            <bl-icon name="trash" [size]="18" />{{ i18n.t('entry.delete') }}
          </button>
        </bl-menu-button>
      }
    </bl-page-head>
    <div class="page-body">
      <ng-content select="[message]" />
      @if (!editable() && !changeable()) {
        <p class="notice">{{ i18n.t('entry.readonly') }}</p>
      }
      @if (leaks(); as count) {
        <div class="notice notice-danger flex flex-wrap items-center gap-3" role="status">
          <div class="min-w-48 flex-1">
            <p class="mb-1 flex items-center gap-2 font-bold">
              <bl-icon name="warning" [size]="18" />{{ i18n.t('leaks.badge') }}
            </p>
            <p>{{ i18n.t('leaks.found', { n: i18n.number(count) }) }}</p>
          </div>
          @if (changeable()) {
            <button type="button" class="btn" (click)="replace.emit()">
              {{ i18n.t('leaks.change') }}
            </button>
          }
        </div>
      }
      @if (problems().length > 0) {
        <ul class="notice notice-warning">
          @for (problem of problems(); track problem) {
            <li class="flex items-center gap-2">
              <bl-icon name="warning" [size]="18" />{{ problem }}
            </li>
          }
        </ul>
      }
      @if (fields().length > 0 || urls().length > 0) {
        <bl-card [level]="3" [heading]="i18n.t(detailsName())" [flush]="true">
          <div class="divide-y divide-line">
            @for (field of fields(); track field.id) {
              @if (field.kind === 'totp') {
                <bl-totp-row [key]="field.value" />
              } @else {
                <bl-value-row
                  [label]="field.name"
                  [value]="field.value"
                  [secret]="field.kind === 'secret'"
                />
              }
            }
            @for (url of urls(); track $index) {
              <bl-value-row [label]="i18n.t('entry.url')" [value]="url.text" [mono]="true">
                @if (url.href) {
                  <a
                    class="btn-icon"
                    target="_blank"
                    rel="noopener noreferrer"
                    [href]="url.href"
                    [blTip]="i18n.t('entry.url.open')"
                    [attr.aria-label]="i18n.t('entry.url.open')"
                    ><bl-icon name="link"
                  /></a>
                }
              </bl-value-row>
            }
          </div>
        </bl-card>
      }
      @if (content().notes) {
        <bl-card [level]="3" [heading]="notesLabel()" [flush]="true">
          <div action class="flex gap-1">
            @if (hidden()) {
              <button
                type="button"
                class="btn-icon"
                [blTip]="i18n.t(open() ? 'entry.hide' : 'entry.show', { name: notesLabel() })"
                [attr.aria-label]="
                  i18n.t(open() ? 'entry.hide' : 'entry.show', { name: notesLabel() })
                "
                (click)="open.set(!open())"
              >
                <bl-icon [name]="open() ? 'hidden' : 'eye'" />
              </button>
            }
            <button
              type="button"
              class="btn-icon"
              [blTip]="i18n.t('entry.copy', { name: notesLabel() })"
              [attr.aria-label]="i18n.t('entry.copy', { name: notesLabel() })"
              (click)="clipboard.copy(content().notes)"
            >
              <bl-icon name="copy" />
            </button>
          </div>
          @if (hidden() && !open()) {
            <button
              type="button"
              class="row-pad flex w-full items-center gap-2 py-6 text-left text-muted hover:bg-raised"
              (click)="open.set(true)"
            >
              <bl-icon name="hidden" />{{ i18n.t('note.hidden') }}
              <span class="underline">{{ i18n.t('entry.show', { name: notesLabel() }) }}</span>
            </button>
          } @else {
            <bl-linked-text class="row-pad py-4" [text]="content().notes" />
          }
        </bl-card>
      } @else if (content().type === 'note') {
        <bl-card [level]="3" [heading]="notesLabel()">
          <p class="text-muted">{{ i18n.t('note.empty') }}</p>
        </bl-card>
      }
      <bl-card [level]="3" [heading]="i18n.t('entry.section.place')" [flush]="true">
        <div class="divide-y divide-line">
          <dl class="px-4 py-2.5">
            <dt class="text-xs text-muted">{{ i18n.t('entry.vault') }}</dt>
            <dd class="break-words">{{ vaultName() }}</dd>
            @if (readers()) {
              <dd class="mt-0.5 text-sm break-words text-muted">{{ readers() }}</dd>
            }
          </dl>
          @if (content().tags.length > 0) {
            <dl class="px-4 py-2.5">
              <dt class="mb-1 text-xs text-muted">{{ i18n.t('entry.tags') }}</dt>
              <dd class="flex flex-wrap gap-1.5">
                @for (tag of content().tags; track tag) {
                  <span class="badge">{{ tag }}</span>
                }
              </dd>
            </dl>
          }
        </div>
      </bl-card>
      @if (history().length > 0) {
        <bl-card
          [level]="3"
          [heading]="i18n.t('entry.history')"
          [flush]="true"
          [foldable]="true"
          [(open)]="historyOpen"
        >
          <div class="divide-y divide-line">
            @for (item of history(); track $index) {
              <bl-value-row [label]="item.label" [value]="item.value" [secret]="item.secret">
                @if (editable()) {
                  <button
                    type="button"
                    class="btn-icon"
                    [blTip]="i18n.t('entry.history.delete', { name: item.label })"
                    [attr.aria-label]="i18n.t('entry.history.delete', { name: item.label })"
                    (click)="forget.emit(item.source)"
                  >
                    <bl-icon name="trash" />
                  </button>
                }
              </bl-value-row>
            }
            @if (editable()) {
              <div class="row-pad py-3">
                <button type="button" class="btn btn-danger" (click)="forget.emit(null)">
                  <bl-icon name="trash" />{{ i18n.t('entry.history.delete-all') }}
                </button>
              </div>
            }
          </div>
        </bl-card>
      }
    </div>
  `,
})
export class EntryDetail {
  protected readonly i18n = inject(I18n);
  readonly content = input.required<EntryContent>();
  readonly editable = input(false);
  readonly vaultName = input('');
  /** Why the password should be changed. */
  readonly problems = input<readonly string[]>([]);
  /** Names of groups by ID, for places the entry has lost. */
  readonly groupNames = input<ReadonlyMap<string, string>>(new Map());
  /** How often the password was found in leaks. */
  readonly leaks = input<number | null>(null);
  readonly changeable = input(false);
  /** Who can see the entry, in words. */
  readonly readers = input('');
  readonly back = input(false);
  readonly left = output();
  readonly replace = output();
  readonly edit = output();
  readonly remove = output();
  /** An earlier value to delete, or null for all of them. */
  readonly forget = output<EntryContent['history'][number] | null>();
  protected readonly clipboard = inject(Clipboard);
  protected readonly hidden = computed(() => isHidden(this.content()));
  /** Closed again as soon as another entry is shown. */
  protected readonly open = linkedSignal({ source: this.content, computation: () => false });
  /** Stays open while earlier values are deleted one by one. */
  protected readonly historyOpen = signal(false);
  protected readonly detailsName = computed(() => `entry.section.${this.content().type}` as const);
  protected readonly notesLabel = computed(() =>
    this.i18n.t(this.content().type === 'note' ? 'note.text' : 'entry.notes'),
  );
  protected readonly typeKey = computed(() => `entry.type.${this.content().type}` as const);
  protected readonly kindAndVault = computed(() =>
    [this.i18n.t(this.typeKey()), this.vaultName()].filter(Boolean).join(' · '),
  );
  protected readonly fields = computed(() =>
    this.content()
      .fields.filter((field) => field.value !== '' && field.id !== HIDDEN_FIELD)
      .map((field) => ({ ...field, name: fieldLabel(this.i18n, field) })),
  );
  protected readonly urls = computed(() =>
    this.content().urls.map((text) => ({ text, href: websiteOf(text) })),
  );
  protected readonly history = computed(() =>
    this.content()
      .history.map((item) => ({
        source: item,
        value: item.fieldId === 'group' ? (this.groupNames().get(item.value) ?? '–') : item.value,
        secret: item.fieldId !== 'group',
        label: `${this.#historyLabel(item.fieldId)}, ${this.i18n.date(item.replacedAt)}`,
      }))
      .reverse(),
  );
  #historyLabel(id: string): string {
    if (id === 'notes') return this.notesLabel();
    return fieldLabel(this.i18n, this.content().fields.find((f) => f.id === id) ?? { id });
  }
}
