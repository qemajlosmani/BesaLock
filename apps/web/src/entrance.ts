import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Brand, I18n, Icon, type TopicId } from '@besalock/ui';
import { Help } from '@besalock/ui/help';

/** The page before the vaults are open: the form, and on wide screens a quiet area beside it. */
@Component({
  selector: 'bl-entrance',
  imports: [Brand, Help, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'flex min-h-0 flex-1' },
  styleUrl: './entrance.scss',
  template: `
    <main class="flex min-h-0 w-full flex-none flex-col overflow-y-auto bg-surface lg:w-[30rem]">
      <div class="mx-auto my-auto w-full max-w-md px-5 py-8 sm:px-8">
        <bl-brand class="mb-8" />
        <ng-content />
        <button
          type="button"
          class="btn btn-ghost mt-4 w-full"
          (click)="wanted.set(true); help.showModal()"
        >
          <bl-icon name="help" />{{ i18n.t('nav.help') }}
        </button>
      </div>
    </main>
    <!-- A window over the form, so that nothing typed there is lost. -->
    <dialog #help class="help-window" aria-labelledby="bl-help-window">
      <header class="flex items-center gap-2 border-b border-line px-5 py-3">
        <h1 id="bl-help-window" class="flex-1 text-lg font-bold">{{ i18n.t('nav.help') }}</h1>
        <button
          type="button"
          class="btn-icon"
          [attr.aria-label]="i18n.t('help.close')"
          (click)="help.close()"
        >
          <bl-icon name="close" />
        </button>
      </header>
      <div class="min-h-0 flex-1 overflow-y-auto p-5">
        <!-- Fetched beforehand, so that it opens without a connection too. -->
        @defer (when wanted(); prefetch on idle) {
          <bl-help [topic]="topic()" (chosen)="topic.set($event)" />
        }
      </div>
    </dialog>
    <aside class="show hidden flex-1 lg:flex">
      <div class="m-auto w-full max-w-xl p-10">
        <svg viewBox="0 0 520 300" fill="none" aria-hidden="true" class="mb-10 w-full">
          <!-- Sealed entries: there is something in them, but it cannot be read. -->
          @for (sheet of sheets; track sheet.y) {
            <g [attr.transform]="'translate(' + sheet.x + ' ' + sheet.y + ')'">
              <rect class="sheet" width="400" height="76" rx="14" [attr.opacity]="sheet.strength" />
              <g [attr.opacity]="sheet.strength">
                <image href="favicon.svg" x="18" y="18" width="40" height="40" />
                <rect class="bar" x="76" y="25" height="8" rx="4" [attr.width]="sheet.title" />
                @for (dot of dots; track dot) {
                  <circle class="dot" cy="49" r="3.5" [attr.cx]="80 + dot * 14" />
                }
              </g>
            </g>
          }
        </svg>
        <p class="text-3xl leading-tight font-bold">{{ i18n.t('entrance.title') }}</p>
        <p class="lede mt-4 max-w-md">{{ i18n.t('entrance.text') }}</p>
      </div>
    </aside>
  `,
})
export class Entrance {
  protected readonly i18n = inject(I18n);
  protected readonly wanted = signal(false);
  protected readonly topic = signal<TopicId | null>(null);
  protected readonly dots = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  protected readonly sheets = [
    { x: 0, y: 8, title: 120, strength: 0.55 },
    { x: 60, y: 108, title: 170, strength: 1 },
    { x: 120, y: 208, title: 96, strength: 0.55 },
  ];
}
