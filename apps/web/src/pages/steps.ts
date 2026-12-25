import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { I18n } from '@besalock/ui';

/** Where one is in a setup with several steps. */
@Component({
  selector: 'bl-steps',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'mb-5 block' },
  template: `
    <p class="mb-2 text-sm font-semibold text-muted">
      {{ i18n.t('steps.place', { n: step(), of: of() }) }}
    </p>
    <div class="flex gap-1.5" aria-hidden="true">
      @for (number of numbers(); track number) {
        <span
          class="h-1 flex-1 rounded-full"
          [class]="number <= step() ? 'bg-accent' : 'bg-line'"
        ></span>
      }
    </div>
  `,
})
export class Steps {
  protected readonly i18n = inject(I18n);
  readonly step = input.required<number>();
  readonly of = input.required<number>();
  protected readonly numbers = computed(() => Array.from({ length: this.of() }, (_, i) => i + 1));
}
