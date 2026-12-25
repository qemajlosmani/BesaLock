import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import {
  Clipboard,
  Confirm,
  ConfirmDialog,
  I18n,
  Icon,
  ThemeService,
  UnlockForm,
} from '@besalock/ui';
import { Entrance } from './entrance.ts';
import { Install } from './install.ts';
import { KitNotice } from './kit-notice.ts';
import { Kit } from './pages/kit.ts';
import { Welcome } from './pages/welcome.ts';
import { passkeysSupported, usePasskey } from './passkey.ts';
import { releaseRefused } from './release-guard.ts';
import { Shell } from './shell.ts';
import { Store } from './store.ts';

@Component({
  selector: 'bl-root',
  imports: [ConfirmDialog, Entrance, Icon, Kit, KitNotice, Shell, UnlockForm, Welcome],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'flex h-dvh flex-col' },
  template: `
    @if (releaseRefused()) {
      <p class="border-b-2 border-danger bg-surface px-4 py-3 text-danger" role="alert">
        <strong class="block">{{ i18n.t('warning.title') }}</strong>
        {{ i18n.t('release.refused') }}
      </p>
    }
    @for (warning of store.warnings(); track $index) {
      <div
        class="flex items-start gap-3 border-b-2 border-danger bg-surface px-4 py-3 text-danger"
        role="alert"
      >
        <bl-icon name="warning" />
        <p class="flex-1">
          <strong class="block">{{ i18n.t('warning.title') }}</strong>
          {{ i18n.t(errorKey(warning.code)) }}
        </p>
        <button type="button" class="btn" (click)="store.client.dismissWarning($index)">
          {{ i18n.t('app.dismiss') }}
        </button>
      </div>
    }
    @if (store.status() === 'unlocked' && !store.kitPage() && !store.settingUp()) {
      @if (!store.online()) {
        <p class="bg-raised px-4 py-2 text-center" role="status">{{ i18n.t('app.offline') }}</p>
      }
      <bl-kit-notice />
      <bl-shell />
    } @else {
      <bl-entrance>
        @if (store.kitPage(); as made) {
          <bl-kit [kit]="made.kit" [steps]="made.steps" (done)="store.kitPage.set(null)" />
        } @else if (store.status() === 'waiting' && !store.settingUp()) {
          <h1 class="mb-2 text-2xl font-bold">{{ i18n.t('waiting.title') }}</h1>
          <p class="mb-6">{{ i18n.t('waiting.text') }}</p>
          @if (store.error()) {
            <p class="notice notice-danger mb-4" role="alert">{{ store.error() }}</p>
          }
          <button
            type="button"
            class="btn btn-primary btn-large w-full"
            [disabled]="store.busy()"
            [attr.aria-busy]="store.busy()"
            (click)="check()"
          >
            {{ i18n.t('waiting.check') }}
          </button>
        } @else if (store.status() === 'locked' && !store.settingUp()) {
          <h1 class="mb-5 text-2xl font-bold">{{ i18n.t('unlock.title') }}</h1>
          <!-- Shown once it is known what comes first, so that nothing moves afterwards. -->
          @if (store.passkeys().length === 0 || passkeysWork() !== undefined) {
            <bl-unlock-form
              [email]="store.account()?.email ?? ''"
              [company]="store.account()?.company ?? ''"
              [server]="store.account()?.server ?? ''"
              [passkey]="store.passkeys().length > 0 && passkeysWork() === true"
              [error]="unlockError()"
              [busy]="store.busy()"
              (unlock)="unlock($event)"
              (withPasskey)="unlockWithPasskey()"
            />
          }
          @if (store.passkeys().length > 0 && passkeysWork() === false) {
            <p class="mt-4 text-sm text-muted">{{ i18n.t('unlock.passkey.unsupported') }}</p>
          }
          <button type="button" class="btn btn-ghost mt-4 w-full" (click)="forget()">
            {{ i18n.t('unlock.other') }}
          </button>
        } @else {
          <bl-welcome (kit)="store.kitPage.set($event)" />
        }
      </bl-entrance>
    }
    <div role="status">
      @if (clipboard.message(); as message) {
        <p class="fixed right-4 bottom-4 z-30 rounded-lg bg-ink px-4 py-2 text-page">
          {{ message }}
        </p>
      }
    </div>
    <bl-confirm />
  `,
})
export class App {
  protected readonly i18n = inject(I18n);
  protected readonly store = inject(Store);
  protected readonly releaseRefused = releaseRefused;
  protected readonly clipboard = inject(Clipboard);
  readonly #confirm = inject(Confirm);

  /** Undefined until the browser has answered. */
  protected readonly passkeysWork = signal<boolean | undefined>(undefined);

  constructor() {
    void passkeysSupported().then((works) => {
      this.passkeysWork.set(works);
    });
    inject(ThemeService);
    inject(Install);
  }
  protected readonly unlockError = computed(() =>
    this.store.reason() === 'wrong_credentials' ? this.i18n.t('unlock.wrong') : this.store.error(),
  );

  protected errorKey(code: ReturnType<Store['warnings']>[number]['code']) {
    return `error.${code}` as const;
  }
  protected async unlock(passphrase: string): Promise<void> {
    await this.store.run((c) => c.unlock(passphrase));
  }
  protected async unlockWithPasskey(): Promise<void> {
    await this.store.run(async (client) => {
      const request = await client.passkeyRequest();
      if (!request.ok) return request;
      const known = this.store.passkeys().map((passkey) => passkey.credentialId);
      const used = await usePasskey(request.value, known);
      if (!used.ok) return used;
      return client.unlockWithPasskey(used.value.credentialId, used.value.prf);
    });
  }
  protected async check(): Promise<void> {
    await this.store.run((c) => c.sync());
  }
  protected async forget(): Promise<void> {
    const question = this.i18n.t('unlock.other.confirm');
    if (await this.#confirm.ask(question, this.i18n.t('app.continue')))
      await this.store.run((c) => c.forgetDevice());
  }
}
