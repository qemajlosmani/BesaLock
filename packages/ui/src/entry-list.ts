import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  model,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { matchesSearch, subtitle, type EntryContent } from '@besalock/core';
import { startDrag } from './drag.ts';
import { Empty } from './empty.ts';
import { I18n } from './i18n.ts';
import { Icon, type IconName } from './icon.ts';
import type { MessageKey } from './messages.ts';
import { Tile } from './tile.ts';

export interface ListedEntry {
  id: string;
  content: EntryContent;
  favourite?: boolean;
}
export const ENTRY_ICONS = { login: 'key', note: 'note', card: 'card' } as const;

/** Search field with the matching entries. Arrow keys move through the list, "/" searches. */
@Component({
  selector: 'bl-entry-list',
  imports: [Empty, Icon, Tile],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'flex min-h-0 flex-col', '(document:keydown)': 'shortcut($event)' },
  styles: `
    .entry {
      border-radius: 0.375rem;
      &:hover {
        background: color-mix(in srgb, var(--bl-raised) 55%, transparent);
      }
      &[aria-current='true'],
      &.picked {
        background: var(--bl-raised);
      }
    }
  `,
  template: `
    <div class="px-3 pt-1 pb-3">
      <label class="sr-only" for="bl-search">{{ i18n.t('entries.search') }}</label>
      <div class="field-box field-search">
        <input
          #search
          id="bl-search"
          type="search"
          class="input"
          aria-keyshortcuts="/"
          autocomplete="off"
          [placeholder]="i18n.t('entries.search')"
          [value]="query()"
          (input)="query.set($any($event.target).value)"
          (keydown.arrowdown)="move($event, 0)"
        />
        @if (query() === '') {
          <kbd class="key-hint" aria-hidden="true">/</kbd>
        }
        <bl-icon name="search" [size]="16" />
      </div>
    </div>
    <p class="sr-only" role="status">{{ i18n.t('entries.count', { n: found().length }) }}</p>
    @if (found().length > 0) {
      <ul class="min-h-0 flex-1 overflow-y-auto px-2 pb-3" [attr.aria-label]="label()">
        @for (entry of found(); track entry.id; let i = $index) {
          <li
            [attr.draggable]="movable() ? 'true' : null"
            (dragstart)="lift($event, entry.id)"
            (dragend)="lifted.emit(null)"
          >
            <button
              type="button"
              class="entry flex w-full items-center gap-3 px-2 py-2 text-left"
              [class.picked]="selecting() && picked().has(entry.id)"
              [attr.aria-current]="!selecting() && entry.id === selected()"
              [attr.aria-pressed]="selecting() ? picked().has(entry.id) : null"
              [attr.data-index]="i"
              (click)="choose(entry.id)"
              (keydown.arrowdown)="move($event, i + 1)"
              (keydown.arrowup)="move($event, i - 1)"
            >
              <bl-tile
                [name]="entry.content.title"
                [icon]="selecting() && picked().has(entry.id) ? 'check' : null"
              />
              <span class="min-w-0 flex-1">
                <span class="block truncate font-semibold">{{ entry.content.title }}</span>
                <span class="block truncate text-xs text-muted">{{
                  lines()?.get(entry.id) ?? line(entry.content)
                }}</span>
              </span>
              @if (entry.favourite) {
                <bl-icon name="starred" [size]="14" class="text-warning" />
                <span class="sr-only">{{ i18n.t('nav.favourites') }}</span>
              }
              @if (leaked().has(entry.id)) {
                <span class="badge badge-sm badge-dot badge-danger">{{
                  i18n.t('leaks.badge')
                }}</span>
              } @else if (toReview().has(entry.id)) {
                <span class="badge badge-sm badge-dot badge-warning">{{
                  i18n.t('entries.review')
                }}</span>
              } @else if (places()?.get(entry.id); as place) {
                <span class="badge badge-sm badge-dot max-w-28"
                  ><span class="truncate">{{ place }}</span></span
                >
              }
            </button>
          </li>
        }
      </ul>
    } @else {
      <bl-empty
        [compact]="true"
        [icon]="entries().length === 0 ? emptyIcon() : 'search'"
        [text]="i18n.t(entries().length === 0 ? empty() : 'entries.none')"
      />
    }
  `,
})
export class EntryList {
  protected readonly i18n = inject(I18n);
  readonly #host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly search = viewChild.required<ElementRef<HTMLInputElement>>('search');
  readonly entries = input.required<readonly ListedEntry[]>();
  readonly selected = input<string | null>(null);
  readonly label = input('');
  /** Entries whose password should be looked at. */
  readonly toReview = input<ReadonlySet<string>>(new Set());
  /** Entries whose password was found in leaks. */
  readonly leaked = input<ReadonlySet<string>>(new Set());
  /** Another second line than the usual one, by entry. */
  readonly lines = input<ReadonlyMap<string, string>>();
  /** Where each entry is, for lists of more than one vault. */
  readonly places = input<ReadonlyMap<string, string>>();
  readonly empty = input<MessageKey>('entries.empty');
  readonly emptyIcon = input<IconName>('key');
  /** Then a click picks entries instead of opening them. */
  readonly selecting = input(false);
  readonly picked = model<ReadonlySet<string>>(new Set());
  readonly chosen = output<string>();
  /** Entries can be dragged somewhere else. There has to be another way with the keyboard. */
  readonly movable = input(false);
  /** The entry being dragged, and null when that is over. */
  readonly lifted = output<string | null>();
  protected readonly query = signal('');
  readonly found = computed(() =>
    this.entries()
      .filter((entry) => matchesSearch(entry.content, this.query()))
      .sort((a, b) => a.content.title.localeCompare(b.content.title, this.i18n.locale())),
  );

  protected lift(event: DragEvent, id: string): void {
    startDrag(event);
    this.lifted.emit(id);
  }
  protected choose(id: string): void {
    if (!this.selecting()) {
      this.chosen.emit(id);
      return;
    }
    const picked = new Set(this.picked());
    if (!picked.delete(id)) picked.add(id);
    this.picked.set(picked);
  }

  protected line(content: EntryContent): string {
    return subtitle(content) || this.i18n.t(`entry.type.${content.type}`);
  }

  protected move(event: Event, index: number): void {
    event.preventDefault();
    if (index < 0) this.search().nativeElement.focus();
    else this.#host.nativeElement.querySelector<HTMLElement>(`[data-index="${index}"]`)?.focus();
  }

  protected shortcut(event: Event): void {
    const target = event.target as HTMLElement;
    const typing = target.closest('input, textarea, select, dialog') !== null;
    if ((event as KeyboardEvent).key === '/' && !typing) {
      event.preventDefault();
      this.search().nativeElement.focus();
    }
  }
}
