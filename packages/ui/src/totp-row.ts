import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  input,
  signal,
} from '@angular/core';
import { currentTotp } from '@besalock/core';
import { I18n } from './i18n.ts';
import { ValueRow } from './value-row.ts';

@Component({
  selector: 'bl-totp-row',
  imports: [ValueRow],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `@if (totp(); as totp) {
      <bl-value-row [label]="i18n.t('field.totp')" [value]="totp.code">
        <span class="text-sm text-muted tabular-nums">{{
          i18n.t('entry.totp.left', { n: totp.secondsLeft })
        }}</span>
      </bl-value-row>
    } @else {
      <p class="row-pad py-3 text-danger">{{ i18n.t('entry.totp.invalid') }}</p>
    }`,
})
export class TotpRow {
  protected readonly i18n = inject(I18n);
  readonly key = input.required<string>();
  readonly #now = signal(Date.now());
  protected readonly totp = computed(() => currentTotp(this.key(), this.#now()));

  constructor() {
    const timer = setInterval(() => {
      this.#now.set(Date.now());
    }, 1000);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(timer);
    });
  }
}
