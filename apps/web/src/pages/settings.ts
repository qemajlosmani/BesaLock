import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Card, Dropdown, I18n, ThemeService, Radios, Reveal, Setting } from '@besalock/ui';
import { LOCK_CHOICES, Preferences } from '../preferences.ts';
import { HelpLink } from '../help-link.ts';
import { Install } from '../install.ts';
import { Store } from '../store.ts';
import { Leaks } from './leaks.ts';
import { SettingsPage } from './settings-page.ts';
import { Passkeys } from './passkeys.ts';
import { PassphraseFields } from './passphrase-fields.ts';

@Component({
  selector: 'bl-settings',
  imports: [
    Card,
    HelpLink,
    Dropdown,
    Leaks,
    Passkeys,
    PassphraseFields,
    Radios,
    Setting,
    SettingsPage,
    Reveal,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<bl-settings-page
    [heading]="i18n.t('nav.general')"
    [text]="i18n.t('settings.text.general')"
  >
    <bl-card [level]="3" [heading]="i18n.t('settings.look')" [flush]="true">
      <div class="divide-y divide-line">
        <bl-setting [name]="i18n.t('settings.theme')" [text]="i18n.t('settings.theme.text')">
          <bl-radios
            [label]="i18n.t('settings.theme')"
            [choices]="themes()"
            [value]="theme.theme()"
            (changed)="theme.choose($any($event))"
          />
        </bl-setting>
        <bl-setting [name]="i18n.t('settings.language')" [text]="i18n.t('settings.language.text')">
          <bl-radios
            [label]="i18n.t('settings.language')"
            [choices]="languages"
            [value]="i18n.locale()"
            (changed)="i18n.choose($any($event))"
          />
        </bl-setting>
        <bl-setting
          [name]="i18n.t('settings.lock-after')"
          [text]="i18n.t('settings.lock-after.text')"
          field="bl-lock"
        >
          <bl-dropdown
            class="w-56"
            fieldId="bl-lock"
            [choices]="lockChoices()"
            [value]="'' + preferences.lockAfter()"
            (changed)="preferences.setLockAfter(+$event)"
          />
        </bl-setting>
        @if (install.offered()) {
          <bl-setting [name]="i18n.t('help.install')" [text]="i18n.t('install.text')">
            <button type="button" class="btn" (click)="install.ask()">
              {{ i18n.t('install.title') }}
            </button>
            <bl-help-link topic="install" />
          </bl-setting>
        }
      </div>
    </bl-card>
    <bl-card [level]="3" [heading]="i18n.t('settings.access')" [flush]="true">
      <div class="divide-y divide-line">
        <div>
          <bl-setting
            [name]="i18n.t('form.passphrase')"
            [text]="i18n.t(changed() ? 'settings.passphrase.done' : 'settings.passphrase.text')"
          >
            @if (!changing()) {
              <button type="button" class="btn" (click)="changing.set(true); changed.set(false)">
                {{ i18n.t('settings.passphrase') }}
              </button>
            }
            <bl-help-link topic="kit" />
          </bl-setting>
          @if (changing()) {
            <form class="flex flex-col gap-4 px-4 pt-1 pb-4" (submit)="change($event, current)">
              <div>
                <label class="field-label" for="bl-current">{{
                  i18n.t('form.passphrase.current')
                }}</label>
                <div class="field-box">
                  <input
                    #current
                    id="bl-current"
                    type="password"
                    class="input"
                    required
                    autocomplete="current-password"
                  /><bl-reveal [field]="current" [name]="i18n.t('form.passphrase')" />
                </div>
              </div>
              <bl-passphrase-fields [(value)]="passphrase" />
              @if (error()) {
                <p class="notice notice-danger" role="alert">{{ error() }}</p>
              }
              <div class="flex justify-end gap-2">
                <button type="button" class="btn" (click)="stop()">
                  {{ i18n.t('app.cancel') }}
                </button>
                <button
                  type="submit"
                  class="btn btn-primary"
                  [disabled]="store.busy() || passphrase() === ''"
                  [attr.aria-busy]="store.busy()"
                >
                  {{ i18n.t(store.busy() ? 'app.working' : 'settings.passphrase') }}
                </button>
              </div>
            </form>
          }
          <p class="sr-only" role="status">
            {{ changed() ? i18n.t('settings.passphrase.done') : '' }}
          </p>
        </div>
        <div>
          <bl-setting
            [name]="i18n.t('settings.setup-code')"
            [text]="i18n.t('settings.setup-code.text')"
          >
            @if (!code()) {
              <button type="button" class="btn" (click)="showCode()">
                {{ i18n.t('settings.setup-code.show') }}
              </button>
            }
            <bl-help-link topic="extension" />
          </bl-setting>
          @if (code()) {
            <output class="mx-4 mb-4 block rounded-lg border border-line p-3 font-mono break-all">{{
              code()
            }}</output>
          }
        </div>
      </div>
    </bl-card>
    <bl-passkeys />
    <bl-card [level]="3" [heading]="i18n.t('leaks.title')">
      <bl-help-link topic="review" />
      <bl-leaks />
    </bl-card>
  </bl-settings-page>`,
})
export class Settings {
  protected readonly i18n = inject(I18n);
  protected readonly store = inject(Store);
  protected readonly theme = inject(ThemeService);
  protected readonly preferences = inject(Preferences);
  protected readonly install = inject(Install);
  protected readonly languages = [
    { value: 'de', label: 'Deutsch' },
    { value: 'en', label: 'English' },
  ];
  protected readonly themes = computed(() =>
    (['system', 'light', 'dark'] as const).map((value) => ({
      value,
      label: this.i18n.t(`settings.theme.${value}`),
    })),
  );
  protected readonly lockChoices = computed(() =>
    LOCK_CHOICES.map((n) => ({ value: `${n}`, label: this.i18n.t('settings.minutes', { n }) })),
  );
  protected readonly passphrase = signal('');
  /** The form is open. */
  protected readonly changing = signal(false);
  protected readonly changed = signal(false);
  protected readonly error = signal('');
  protected readonly code = signal('');

  protected async showCode(): Promise<void> {
    this.code.set((await this.store.run((c) => c.setupCode()))?.value ?? '');
  }
  protected async change(event: Event, current: HTMLInputElement): Promise<void> {
    event.preventDefault();
    const next = this.passphrase();
    const done = await this.store.run((c) => c.changePassphrase(current.value, next));
    this.error.set(this.store.error());
    if (done === null) return;
    this.stop();
    this.changed.set(true);
  }
  protected stop(): void {
    this.changing.set(false);
    this.passphrase.set('');
    this.error.set('');
  }
}
