import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** One line of the settings: name and explanation on the left, what is inside on the right. */
@Component({
  selector: 'bl-setting',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'setting' },
  template: `<div class="min-w-0 flex-1 basis-56">
      @if (field()) {
        <label class="font-medium" [for]="field()">{{ name() }}</label>
      } @else {
        <p class="font-medium">{{ name() }}</p>
      }
      @if (text()) {
        <p class="mt-0.5 text-sm text-muted">{{ text() }}</p>
      }
    </div>
    <div class="flex max-w-full items-center gap-1"><ng-content /></div>`,
})
export class Setting {
  readonly name = input.required<string>();
  readonly text = input('');
  /** ID of the field that the name belongs to. */
  readonly field = input('');
}
