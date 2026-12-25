import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Card, I18n, Icon, Reveal } from '@besalock/ui';
import { HelpLink } from '../help-link.ts';
import { Store } from '../store.ts';
import { SettingsPage } from './settings-page.ts';

/** Shows whether a recovery kit was confirmed, and makes a new one. */
@Component({
  selector: 'bl-recovery-kit',
  imports: [Card, HelpLink, Icon, Reveal, SettingsPage],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<bl-settings-page [heading]="i18n.t('nav.kit')" [text]="i18n.t('settings.text.kit')">
    @if (store.kitOutcome(); as outcome) {
      <p class="notice" [class]="tone[outcome]" role="status">
        {{ i18n.t(outcomeKey(outcome)) }}
      </p>
    }
    <bl-card [level]="3" [heading]="i18n.t('kit.status')">
      <bl-help-link topic="kit" />
      <p class="flex items-start gap-3">
        <bl-icon
          [name]="confirmed() ? 'check' : 'warning'"
          [class]="confirmed() ? 'text-success' : 'text-warning'"
        />
        <span class="flex-1">{{ status() }}</span>
      </p>
    </bl-card>
    <bl-card [level]="3" [heading]="i18n.t('kit.new')">
      <p class="mb-4">{{ i18n.t('kit.new.text') }}</p>
      <form class="flex flex-col gap-4" (submit)="make($event, passphrase)">
        <div>
          <label class="field-label" for="bl-kit-passphrase">{{
            i18n.t('form.passphrase.current')
          }}</label>
          <div class="field-box">
            <input
              #passphrase
              id="bl-kit-passphrase"
              type="password"
              class="input"
              required
              autocomplete="current-password"
              aria-describedby="bl-kit-passphrase-hint"
            /><bl-reveal [field]="passphrase" [name]="i18n.t('form.passphrase')" />
          </div>
          <p id="bl-kit-passphrase-hint" class="field-hint">
            {{ i18n.t('kit.new.passphrase') }}
          </p>
        </div>
        @if (error()) {
          <p class="notice notice-danger" role="alert">{{ error() }}</p>
        }
        <button
          type="submit"
          class="btn btn-primary self-start"
          [disabled]="store.busy()"
          [attr.aria-busy]="store.busy()"
        >
          {{ i18n.t(store.busy() ? 'app.working' : 'kit.new') }}
        </button>
      </form>
    </bl-card>
    <bl-card [level]="3" [heading]="i18n.t('kit.facts')">
      <ul class="flex list-disc flex-col gap-2 pl-5">
        <li>{{ i18n.t('kit.facts.until') }}</li>
        <li>{{ i18n.t('kit.facts.after') }}</li>
        <li>{{ i18n.t('kit.facts.secret') }}</li>
        <li>{{ i18n.t('kit.facts.copy') }}</li>
        <li>{{ i18n.t('kit.facts.destroy') }}</li>
      </ul>
    </bl-card>
  </bl-settings-page>`,
})
export class RecoveryKitPage {
  protected readonly i18n = inject(I18n);
  protected readonly store = inject(Store);
  protected readonly tone = {
    done: 'notice-success',
    dropped: '',
    conflict: 'notice-warning',
    unsure: 'notice-warning',
  } as const;
  protected readonly error = signal('');
  protected readonly confirmed = computed(() => this.store.kit().status === 'confirmed');
  protected readonly status = computed(() => {
    const { status, confirmedAt } = this.store.kit();
    const date = confirmedAt === null ? '' : this.i18n.date(confirmedAt);
    return this.i18n.t(`kit.status.${status}`, { date });
  });

  protected outcomeKey(outcome: keyof typeof this.tone) {
    return `kit.outcome.${outcome}` as const;
  }

  protected async make(event: Event, field: HTMLInputElement): Promise<void> {
    event.preventDefault();
    this.store.kitOutcome.set(null);
    this.error.set('');
    const made = await this.store.run((c) => c.newRecoveryKit(field.value));
    this.error.set(this.store.error());
    if (made === null) return;
    field.value = '';
    this.store.kitPage.set({ kit: made.value, steps: null });
  }
}
