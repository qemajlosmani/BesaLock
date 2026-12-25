import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { I18n } from './i18n.ts';

/** Agreeing to the check with Have I Been Pwned, starting it, and what is known so far. */
@Component({
  selector: 'bl-leak-check',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="flex items-start gap-4">
      <div class="min-w-0 flex-1">
        <label class="font-medium" for="bl-leaks-on">{{ i18n.t('leaks.on') }}</label>
        <p id="bl-leaks-text" class="mt-0.5 text-sm text-muted">{{ i18n.t('leaks.text') }}</p>
      </div>
      <input
        #on
        id="bl-leaks-on"
        type="checkbox"
        class="check switch mt-0.5"
        aria-describedby="bl-leaks-text"
        [checked]="check().on"
        (change)="switched.emit(on.checked)"
      />
    </div>
    @if (check().on) {
      <div class="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        <button
          type="button"
          class="btn"
          [disabled]="check().progress !== null"
          [attr.aria-busy]="check().progress !== null"
          (click)="started.emit()"
        >
          {{ i18n.t('leaks.now') }}
        </button>
        <p class="min-w-0 flex-1 text-sm text-muted" role="status">
          @if (check().progress; as progress) {
            {{ i18n.t('leaks.running', progress) }}
          } @else {
            @if (check().since; as since) {
              {{ i18n.t('leaks.since', { date: i18n.date(since) }) }}
            }
            @if (check().open > 0) {
              {{ i18n.t('leaks.open', { n: check().open }) }}
            }
          }
        </p>
      </div>
      @if (error()) {
        <p class="notice notice-danger mt-3" role="alert">{{ error() }}</p>
      }
      <p class="field-hint mt-3">{{ i18n.t('leaks.limits') }}</p>
    }
  `,
})
export class LeakCheck {
  protected readonly i18n = inject(I18n);
  readonly check = input.required<{
    on: boolean;
    since: number | null;
    open: number;
    progress: { done: number; total: number } | null;
  }>();
  readonly error = input('');
  readonly switched = output<boolean>();
  readonly started = output();
}
