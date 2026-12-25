import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  model,
  signal,
} from '@angular/core';
import { CapsLock, I18n, StrengthMeter, Reveal } from '@besalock/ui';

/** New passphrase, entered twice. `value` is empty until both fields agree. */
@Component({
  selector: 'bl-passphrase-fields',
  imports: [CapsLock, StrengthMeter, Reveal],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="flex flex-col gap-4">
      <div>
        <label class="field-label" for="bl-new-passphrase">{{
          i18n.t('form.passphrase.new')
        }}</label>
        <div class="field-box">
          <input
            #newPassphrase
            id="bl-new-passphrase"
            type="password"
            class="input"
            [class.input-large]="large()"
            required
            autocomplete="new-password"
            aria-describedby="bl-new-passphrase-hint"
            (input)="first.set($any($event.target).value); update()"
          /><bl-reveal [field]="newPassphrase" [name]="i18n.t('form.passphrase')" />
        </div>
        <bl-caps-lock [field]="newPassphrase" />
        <p id="bl-new-passphrase-hint" class="field-hint">
          {{ i18n.t('form.passphrase.hint') }}
        </p>
        @if (first()) {
          <bl-strength class="mt-2 block" [password]="first()" />
        }
      </div>
      <div>
        <label class="field-label" for="bl-repeat-passphrase">{{
          i18n.t('form.passphrase.repeat')
        }}</label>
        <div class="field-box">
          <input
            #repeatPassphrase
            id="bl-repeat-passphrase"
            type="password"
            class="input"
            [class.input-large]="large()"
            required
            autocomplete="new-password"
            [attr.aria-invalid]="differs()"
            [attr.aria-describedby]="differs() ? 'bl-repeat-error' : null"
            (input)="second.set($any($event.target).value); update()"
          /><bl-reveal [field]="repeatPassphrase" [name]="i18n.t('form.passphrase')" />
        </div>
        @if (differs()) {
          <p id="bl-repeat-error" class="field-error">
            {{ i18n.t('form.passphrase.differs') }}
          </p>
        }
      </div>
    </div>
  `,
})
export class PassphraseFields {
  protected readonly i18n = inject(I18n);
  readonly value = model('');
  /** As high as the other fields in front of the vaults. */
  readonly large = input(false);
  protected readonly first = signal('');
  protected readonly second = signal('');
  protected readonly differs = computed(
    () => this.second() !== '' && !this.first().startsWith(this.second()),
  );
  protected update(): void {
    this.value.set(this.first() === this.second() ? this.first() : '');
  }
}
