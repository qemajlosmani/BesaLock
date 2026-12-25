import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

let nextId = 0;

/** A few choices side by side, all in view. For more than three there is the dropdown. */
@Component({
  selector: 'bl-radios',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'flex flex-wrap gap-x-5 gap-y-2',
    role: 'radiogroup',
    '[attr.aria-label]': 'label()',
  },
  template: `@for (choice of choices(); track choice.value) {
    <label class="choice min-h-6 cursor-pointer">
      <input
        type="radio"
        class="check radio"
        [name]="id"
        [value]="choice.value"
        [checked]="choice.value === value()"
        (change)="changed.emit(choice.value)"
      />{{ choice.label }}
    </label>
  }`,
})
export class Radios {
  /** What is chosen here, for screen readers. */
  readonly label = input.required<string>();
  readonly choices = input.required<readonly { value: string; label: string }[]>();
  readonly value = input.required<string>();
  readonly changed = output<string>();
  protected readonly id = `bl-radios-${nextId++}`;
}
