import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { strengthOf } from '@besalock/core';
import { I18n } from './i18n.ts';

const LOOK = {
  weak: { bars: 1, colour: 'bg-danger', text: 'text-danger' },
  fair: { bars: 2, colour: 'bg-warning', text: 'text-warning' },
  strong: { bars: 3, colour: 'bg-success', text: 'text-success' },
};

@Component({
  selector: 'bl-strength',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="flex items-center gap-2 text-sm">
    <span class="sr-only">{{ i18n.t('strength.label') }}:</span>
    <span class="flex gap-1" aria-hidden="true">
      @for (bar of [1, 2, 3]; track bar) {
        <span
          class="h-1.5 w-8 rounded-full"
          [class]="bar <= look().bars ? look().colour : 'bg-line'"
        ></span>
      }
    </span>
    <span class="font-semibold" [class]="look().text">{{ i18n.t(label()) }}</span>
  </div>`,
})
export class StrengthMeter {
  protected readonly i18n = inject(I18n);
  readonly password = input.required<string>();
  readonly #strength = computed(() => strengthOf(this.password()));
  protected readonly look = computed(() => LOOK[this.#strength()]);
  protected readonly label = computed(() => `strength.${this.#strength()}` as const);
}
