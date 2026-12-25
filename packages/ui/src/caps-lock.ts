import { ChangeDetectionStrategy, Component, effect, inject, input, signal } from '@angular/core';
import { I18n } from './i18n.ts';

/** Says so while Caps Lock is on and the cursor is in the password field. */
@Component({
  selector: 'bl-caps-lock',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'status', class: 'block' },
  template: `@if (on()) {
    <span class="field-hint text-warning">{{ i18n.t('form.caps-lock') }}</span>
  }`,
})
export class CapsLock {
  protected readonly i18n = inject(I18n);
  readonly field = input.required<HTMLInputElement>();
  protected readonly on = signal(false);

  constructor() {
    effect((onCleanup) => {
      const field = this.field();
      const look = (event: Event) => {
        // Password managers send key events without this function.
        const key = event as Partial<KeyboardEvent>;
        this.on.set(event.type !== 'blur' && key.getModifierState?.('CapsLock') === true);
      };
      const names = ['keydown', 'keyup', 'blur'];
      for (const name of names) field.addEventListener(name, look);
      onCleanup(() => {
        for (const name of names) field.removeEventListener(name, look);
      });
    });
  }
}
