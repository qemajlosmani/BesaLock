import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { PRODUCT_NAME, type PasskeyView } from '@besalock/client';
import { Card, Confirm, I18n, Reveal, Setting } from '@besalock/ui';
import { deviceName } from '../device-name.ts';
import { createPasskey, forgetPasskey, passkeysSupported } from '../passkey.ts';
import { HelpLink } from '../help-link.ts';
import { Store } from '../store.ts';

@Component({
  selector: 'bl-passkeys',
  imports: [Card, HelpLink, Reveal, Setting],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<bl-card [level]="3" [heading]="i18n.t('settings.passkeys')" [flush]="true">
    <bl-help-link topic="passkeys" />
    <div class="divide-y divide-line">
      @for (passkey of store.passkeys(); track passkey.id) {
        <bl-setting
          [name]="passkey.name"
          [text]="i18n.t('settings.passkeys.added', { date: i18n.date(passkey.createdAt) })"
        >
          <button
            type="button"
            class="btn"
            [disabled]="store.busy()"
            [attr.aria-label]="i18n.t('settings.passkeys.remove.name', { name: passkey.name })"
            (click)="remove(passkey)"
          >
            {{ i18n.t('settings.passkeys.remove') }}
          </button>
        </bl-setting>
      }
      <div>
        <bl-setting
          [name]="i18n.t('settings.passkeys.use')"
          [text]="
            i18n.t(
              supported() === false ? 'settings.passkeys.unavailable' : 'settings.passkeys.text'
            )
          "
        >
          @if (supported() !== false && !adding()) {
            <button type="button" class="btn" (click)="adding.set(true)">
              {{ i18n.t('settings.passkeys.add') }}
            </button>
          }
        </bl-setting>
        @if (error() && !adding()) {
          <p class="notice notice-danger mx-4 mb-4" role="alert">{{ error() }}</p>
        }
        @if (adding()) {
          <form class="flex flex-col gap-4 px-4 pt-1 pb-4" (submit)="add($event, name, passphrase)">
            <div>
              <label class="field-label" for="bl-passkey-name">{{
                i18n.t('settings.passkeys.name')
              }}</label>
              <input
                #name
                id="bl-passkey-name"
                class="input"
                required
                maxlength="100"
                autocomplete="off"
                [value]="preset"
              />
            </div>
            <div>
              <label class="field-label" for="bl-passkey-passphrase">{{
                i18n.t('form.passphrase.current')
              }}</label>
              <div class="field-box">
                <input
                  #passphrase
                  id="bl-passkey-passphrase"
                  type="password"
                  class="input"
                  required
                  autocomplete="current-password"
                /><bl-reveal [field]="passphrase" [name]="i18n.t('form.passphrase')" />
              </div>
            </div>
            @if (error()) {
              <p class="notice notice-danger" role="alert">{{ error() }}</p>
            }
            <div class="flex justify-end gap-2">
              <button type="button" class="btn" (click)="adding.set(false); error.set('')">
                {{ i18n.t('app.cancel') }}
              </button>
              <button
                type="submit"
                class="btn btn-primary"
                [disabled]="store.busy()"
                [attr.aria-busy]="store.busy()"
              >
                {{ i18n.t(store.busy() ? 'app.working' : 'settings.passkeys.add') }}
              </button>
            </div>
          </form>
        }
      </div>
    </div>
  </bl-card>`,
})
export class Passkeys {
  protected readonly i18n = inject(I18n);
  protected readonly store = inject(Store);
  readonly #confirm = inject(Confirm);
  protected readonly preset = deviceName(navigator.userAgent);
  /** The form is open. */
  protected readonly adding = signal(false);
  protected readonly supported = signal<boolean | undefined>(undefined);
  /** Kept here, because the page around it has actions and errors of its own. */
  protected readonly error = signal('');

  constructor() {
    void passkeysSupported().then((works) => {
      this.supported.set(works);
    });
  }

  protected async add(
    event: Event,
    name: HTMLInputElement,
    field: HTMLInputElement,
  ): Promise<void> {
    event.preventDefault();
    this.error.set('');
    const passphrase = field.value;
    const done = await this.store.run(async (client) => {
      const approved = await client.checkPassphrase(passphrase);
      if (!approved.ok) return approved;
      const request = await client.passkeyRequest();
      if (!request.ok) return request;
      const person = { email: this.store.account()?.email ?? '', appName: PRODUCT_NAME };
      const known = this.store.passkeys().map((passkey) => passkey.credentialId);
      const made = await createPasskey(request.value, person, known);
      if (!made.ok) return made;
      const added = await client.addPasskey({ passphrase, name: name.value.trim(), ...made.value });
      if (!added.ok) await forgetPasskey(made.value.credentialId);
      return added;
    });
    if (done !== null) this.adding.set(false);
    this.error.set(this.store.error());
  }

  protected async remove(passkey: PasskeyView): Promise<void> {
    const question = this.i18n.t('settings.passkeys.remove.confirm');
    if (!(await this.#confirm.ask(question, this.i18n.t('settings.passkeys.remove')))) return;
    this.error.set('');
    const done = await this.store.run((client) => client.removePasskey(passkey.id));
    if (done !== null) await forgetPasskey(passkey.credentialId);
    this.error.set(this.store.error());
  }
}
