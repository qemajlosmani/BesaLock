import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { Empty } from '../empty.ts';
import { I18n } from '../i18n.ts';
import { Icon } from '../icon.ts';
import { linesOf, parseHelp, type Block } from './parse.ts';
import { HELP, TOPICS, type TopicId } from './topics.ts';

const PARTS = ['everyone', 'owners', 'operator'] as const;

export const isTopic = (id: string | undefined): id is TopicId =>
  TOPICS.some((topic) => topic.id === id);

/**
 * The help with its search. Everything is part of the program, so it works without a connection.
 * With little width, in the extension or on a phone, the list and the topic take turns.
 */
@Component({
  selector: 'bl-help',
  imports: [Empty, Icon, NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: '@container block' },
  template: `
    <div class="@3xl:grid @3xl:grid-cols-[16rem_minmax(0,1fr)]">
      <!-- Beside a long topic the list stays in view, with a scrollbar of its own. -->
      <div
        class="@3xl:sticky @3xl:top-0 @3xl:-mx-1 @3xl:max-h-dvh @3xl:self-start @3xl:overflow-y-auto @3xl:px-1 @3xl:pt-1"
        [class]="topic() ? 'hidden @3xl:block' : ''"
      >
        <label class="sr-only" for="bl-help-search">{{ i18n.t('help.search') }}</label>
        <div class="field-box field-search mb-4">
          <input
            id="bl-help-search"
            type="search"
            class="input"
            autocomplete="off"
            [placeholder]="i18n.t('help.search')"
            [value]="query()"
            (input)="query.set($any($event.target).value)"
          />
          <bl-icon name="search" [size]="16" />
        </div>
        <p class="sr-only" role="status">
          {{ query().trim() === '' ? '' : i18n.t('help.count', { n: found().length }) }}
        </p>
        <nav [attr.aria-label]="i18n.t('nav.help')">
          @for (part of parts(); track part.id) {
            @if (query().trim() === '') {
              <h2 class="mt-4 mb-1 px-2.5 text-xs font-semibold text-muted first:mt-0">
                {{ i18n.t(part.title) }}
              </h2>
            }
            <ul>
              @for (row of part.topics; track row.id) {
                <li>
                  <button
                    type="button"
                    class="flex w-full items-start gap-2.5 rounded-md px-2.5 py-2 text-left hover:bg-raised"
                    [class.bg-raised]="row.id === topic()"
                    [attr.data-topic]="row.id"
                    [attr.aria-current]="row.id === topic() ? 'page' : null"
                    (click)="choose(row.id)"
                  >
                    <bl-icon [name]="row.icon" [size]="18" class="mt-0.5" />
                    <span class="min-w-0 flex-1">
                      <span class="block font-medium">{{ row.title }}</span>
                      @if (row.line) {
                        <span class="block text-xs text-muted">{{ row.line }}</span>
                      }
                    </span>
                  </button>
                </li>
              }
            </ul>
          }
        </nav>
        @if (found().length === 0) {
          <bl-empty [compact]="true" icon="search" [text]="i18n.t('help.none')" />
        }
      </div>
      <article
        #article
        class="min-w-0 scroll-mt-4 leading-relaxed @3xl:ml-6 @3xl:border-l @3xl:border-line @3xl:pl-10"
        aria-labelledby="bl-help-title"
        [class]="topic() ? '' : 'hidden @3xl:block'"
      >
        <button type="button" class="btn btn-ghost mb-3 -ml-3 @3xl:hidden" (click)="backToList()">
          <bl-icon name="back" />{{ i18n.t('help.all') }}
        </button>
        <h2 #title id="bl-help-title" tabindex="-1" class="mb-4 text-xl font-bold outline-none">
          {{ i18n.t(titleKey(shown())) }}
        </h2>
        @for (block of blocks(); track $index) {
          @switch (block.kind) {
            @case ('heading') {
              <h3 class="mt-7 mb-2 text-base font-bold">
                <ng-container *ngTemplateOutlet="line; context: { $implicit: block.spans }" />
              </h3>
            }
            @case ('paragraph') {
              <p class="mb-3">
                <ng-container *ngTemplateOutlet="line; context: { $implicit: block.spans }" />
              </p>
            }
            @case ('warning') {
              <p class="notice notice-warning my-4">
                <ng-container *ngTemplateOutlet="line; context: { $implicit: block.spans }" />
              </p>
            }
            @case ('points') {
              <ul class="mb-3 list-disc space-y-1.5 pl-5">
                @for (item of block.items; track $index) {
                  <li>
                    <ng-container *ngTemplateOutlet="line; context: { $implicit: item }" />
                  </li>
                }
              </ul>
            }
            @case ('steps') {
              <ol class="mb-3 list-decimal space-y-1.5 pl-6">
                @for (item of block.items; track $index) {
                  <li>
                    <ng-container *ngTemplateOutlet="line; context: { $implicit: item }" />
                  </li>
                }
              </ol>
            }
            @case ('commands') {
              <!-- Long commands wrap, so that nothing has to be scrolled sideways. -->
              <div
                class="mb-3 space-y-1.5 rounded-lg border border-line p-3 font-mono text-[0.8125rem]"
              >
                @for (command of block.lines; track $index) {
                  <code class="block wrap-anywhere">{{ command }}</code>
                }
              </div>
            }
          }
        }
      </article>
    </div>
    <ng-template #line let-spans>
      @for (span of spans; track $index) {
        @switch (span.kind) {
          @case ('name') {
            <b class="font-semibold">{{ span.text }}</b>
          }
          @case ('topic') {
            <button
              type="button"
              class="font-semibold text-accent underline"
              (click)="choose(span.id)"
            >
              {{ span.text }}
            </button>
          }
          @case ('code') {
            <code class="rounded bg-raised px-1 py-0.5 font-mono text-[0.9em] wrap-anywhere">{{
              span.text
            }}</code>
          }
          @default {
            <span>{{ span.text }}</span>
          }
        }
      }
    </ng-template>
  `,
})
export class Help {
  protected readonly i18n = inject(I18n);
  readonly #host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly #injector = inject(Injector);
  private readonly article = viewChild.required<ElementRef<HTMLElement>>('article');
  private readonly title = viewChild.required<ElementRef<HTMLElement>>('title');
  /** Null shows the list, and beside it the first topic if there is room. */
  readonly topic = input<TopicId | null>(null);
  readonly chosen = output<TopicId | null>();
  protected readonly query = signal('');
  protected readonly shown = computed(() => this.topic() ?? TOPICS[0].id);
  readonly #topics = computed(() =>
    TOPICS.map((topic) => {
      const title = this.i18n.t(this.titleKey(topic.id));
      return { ...topic, title, lines: linesOf(this.#blocksOf(topic.id)) };
    }),
  );
  protected readonly blocks = computed(() => this.#blocksOf(this.shown()));
  protected readonly found = computed(() => {
    const lower = (text: string) => text.toLocaleLowerCase(this.i18n.locale());
    const words = lower(this.query()).split(/\s+/).filter(Boolean);
    return this.#topics().flatMap((topic) => {
      const text = lower([topic.title, ...topic.lines].join('\n'));
      if (!words.every((word) => text.includes(word))) return [];
      const [first] = words;
      const line = first === undefined ? '' : topic.lines.find((l) => lower(l).includes(first));
      return [{ ...topic, line: part(line ?? '', lower(line ?? '').indexOf(first ?? '')) }];
    });
  });
  protected readonly parts = computed(() =>
    PARTS.map((id) => ({
      id,
      title: `help.part.${id}` as const,
      topics: this.found().filter((topic) => topic.part === id),
    })).filter(({ topics }) => topics.length > 0),
  );

  protected titleKey(id: TopicId) {
    return `help.${id}` as const;
  }
  #blocksOf(id: TopicId): Block[] {
    return parseHelp(HELP[this.i18n.locale()][id], this.i18n.t);
  }
  protected choose(id: TopicId): void {
    this.chosen.emit(id);
    this.#afterwards(() => {
      this.article().nativeElement.scrollIntoView({ block: 'start' });
      this.title().nativeElement.focus({ preventScroll: true });
    });
  }
  protected backToList(): void {
    const left = this.shown();
    this.chosen.emit(null);
    this.#afterwards(() => {
      this.#host.nativeElement.querySelector<HTMLElement>(`[data-topic=${left}]`)?.focus();
    });
  }
  #afterwards(action: () => void): void {
    // The page around decides which topic is shown, so wait until it has.
    setTimeout(() => {
      afterNextRender(action, { injector: this.#injector });
    });
  }
}

/** The words around a match, short enough for two lines. */
function part(line: string, at: number): string {
  const from = at > 40 ? line.lastIndexOf(' ', at - 25) + 1 : 0;
  const end = line.length > from + 90 ? line.lastIndexOf(' ', from + 90) : line.length;
  return `${from > 0 ? '… ' : ''}${line.slice(from, end)}${end < line.length ? ' …' : ''}`;
}
