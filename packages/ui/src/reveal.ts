import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { I18n } from './i18n.ts';
import { Icon } from './icon.ts';
import { Tip } from './tip.ts';

/** Shows or hides what is typed into the password field in front of it, inside a .field-box. */
@Component({
  selector: 'bl-reveal',
  imports: [Icon, Tip],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<button
    type="button"
    class="field-action"
    [blTip]="text()"
    [attr.aria-label]="text()"
    [attr.aria-pressed]="visible()"
    (click)="toggle()"
  >
    <bl-icon [name]="visible() ? 'hidden' : 'eye'" />
  </button>`,
})
export class Reveal {
  protected readonly i18n = inject(I18n);
  readonly field = input.required<HTMLInputElement>();
  readonly name = input.required<string>();
  protected readonly visible = signal(false);
  protected text(): string {
    return this.i18n.t(this.visible() ? 'entry.hide' : 'entry.show', { name: this.name() });
  }
  protected toggle(): void {
    this.visible.update((visible) => !visible);
    this.field().type = this.visible() ? 'text' : 'password';
  }
}
