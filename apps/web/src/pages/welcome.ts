import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  Injector,
  output,
  signal,
} from '@angular/core';
import type { FailReason, RecoveryKit } from '@besalock/client';
import { CapsLock, I18n, Icon, type IconName, type MessageKey, Reveal } from '@besalock/ui';
import { deviceName } from '../device-name.ts';
import { Store } from '../store.ts';
import { PassphraseFields } from './passphrase-fields.ts';
import { Steps } from './steps.ts';

type Path = 'create' | 'join' | 'device' | 'recover';
interface TextField {
  name: string;
  label: MessageKey;
  type?: string;
  hint?: MessageKey;
  preset?: string;
  autocomplete?: 'organization';
  max?: number;
}
/** What the first step of a setup asks for. After these failures the person goes back to it. */
const FIRST_STEP: ReadonlySet<FailReason> = new Set([
  'unreachable',
  'invalid_answer',
  'client_too_old',
  'server_too_old',
  'invalid_setup_code',
  'invalid_code',
  'wrong_credentials',
] satisfies FailReason[]);

/** Everything a person can do on a device that knows no account yet. */
@Component({
  selector: 'bl-welcome',
  imports: [CapsLock, Icon, PassphraseFields, Reveal, Steps],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (path(); as path) {
      <button
        type="button"
        class="btn btn-ghost mb-4 -ml-3"
        [disabled]="store.busy()"
        (click)="back()"
      >
        <bl-icon name="back" />{{ i18n.t('app.back') }}
      </button>
      @if (steps[path] > 1) {
        <bl-steps [step]="step()" [of]="steps[path]" />
      }
      <h1 class="mb-1 text-2xl font-bold">{{ i18n.t(titleKey(path)) }}</h1>
      <p class="mb-6 text-muted">{{ i18n.t(textKey(path)) }}</p>
      <form #form (submit)="submit($event, form, path)">
        <fieldset
          class="flex flex-col gap-4"
          [hidden]="step() !== 1"
          [disabled]="step() !== 1"
          [attr.aria-label]="i18n.t(titleKey(path))"
        >
          @if (path === 'join' && link) {
            <p class="notice">{{ i18n.t('welcome.join.from', { host: linkHost }) }}</p>
          }
          @for (field of fields[path]; track field.name) {
            <div>
              <label class="field-label" [for]="'bl-' + field.name">{{
                i18n.t(field.label)
              }}</label>
              <input
                class="input input-large"
                required
                autocomplete="off"
                spellcheck="false"
                [id]="'bl-' + field.name"
                [name]="field.name"
                [type]="field.type ?? 'text'"
                [attr.maxlength]="field.max"
                [autocomplete]="field.autocomplete ?? 'off'"
                [value]="field.preset ?? ''"
                [attr.aria-describedby]="field.hint ? 'bl-' + field.name + '-hint' : null"
              />
              @if (field.hint) {
                <p class="field-hint" [id]="'bl-' + field.name + '-hint'">
                  {{ i18n.t(field.hint) }}
                </p>
              }
            </div>
          }
        </fieldset>
        @if (path === 'device') {
          <div class="mt-4">
            <label class="field-label" for="bl-passphrase">{{ i18n.t('form.passphrase') }}</label>
            <div class="field-box">
              <input
                #current
                id="bl-passphrase"
                name="passphrase"
                type="password"
                class="input input-large"
                required
                autocomplete="current-password"
              /><bl-reveal [field]="current" [name]="i18n.t('form.passphrase')" />
            </div>
            <bl-caps-lock [field]="current" />
          </div>
        } @else {
          <fieldset
            class="flex flex-col gap-4"
            [class.mt-4]="path === 'join'"
            [hidden]="step() !== passphraseStep(path)"
            [disabled]="step() !== passphraseStep(path)"
            [attr.aria-label]="i18n.t('form.passphrase.new')"
          >
            @if (path === 'create') {
              <div>
                <label class="field-label" for="bl-email">{{ i18n.t('form.email') }}</label>
                <input
                  id="bl-email"
                  name="email"
                  type="email"
                  class="input input-large"
                  required
                  autocomplete="username"
                />
              </div>
            }
            <bl-passphrase-fields [large]="true" [(value)]="passphrase" />
          </fieldset>
        }
        @if (store.error()) {
          <p class="notice notice-danger mt-4" role="alert">{{ store.error() }}</p>
        }
        <button
          type="submit"
          class="btn btn-primary btn-large mt-6 w-full"
          [disabled]="
            store.busy() ||
            (path !== 'device' && step() === passphraseStep(path) && passphrase() === '')
          "
          [attr.aria-busy]="store.busy()"
        >
          {{ i18n.t(store.busy() ? 'app.working' : 'app.continue') }}
        </button>
      </form>
    } @else {
      <h1 class="mb-5 text-2xl font-bold">{{ i18n.t('welcome.title') }}</h1>
      <ul class="flex flex-col gap-2">
        @for (option of options; track option.path) {
          <li>
            <button
              type="button"
              class="flex w-full items-center gap-3.5 rounded-lg border border-line p-3 text-left hover:border-accent hover:bg-raised"
              (click)="choose(option.path)"
            >
              <span
                class="grid size-10 flex-none place-items-center rounded-lg bg-selected text-accent"
                ><bl-icon [name]="option.icon" [size]="20"
              /></span>
              <span class="flex-1">
                <span class="block font-semibold">{{ i18n.t(titleKey(option.path)) }}</span>
                <span class="block text-sm text-muted">{{ i18n.t(hintKey(option.path)) }}</span>
              </span>
              <bl-icon name="right" class="text-muted" />
            </button>
          </li>
        }
      </ul>
    }
  `,
})
export class Welcome {
  protected readonly i18n = inject(I18n);
  protected readonly store = inject(Store);
  readonly #page = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly #injector = inject(Injector);
  readonly kit = output<{ kit: RecoveryKit; steps: number }>();
  protected readonly passphrase = signal('');
  // The invitation is after "#", which browsers do not send to the server.
  protected readonly link = location.hash.startsWith('#invite=') ? location.href : '';
  protected readonly linkHost = URL.parse(this.link)?.host ?? '';
  protected readonly path = signal<Path | null>(this.link === '' ? null : 'join');
  protected readonly step = signal(1);
  /** With the recovery kit at the end of the first two. */
  protected readonly steps: Record<Path, number> = { create: 3, join: 2, device: 1, recover: 2 };
  protected readonly options: { path: Path; icon: IconName }[] = [
    { path: 'join', icon: 'people' },
    { path: 'device', icon: 'device' },
    { path: 'create', icon: 'vault' },
    { path: 'recover', icon: 'note' },
  ];
  protected readonly fields: Record<Path, TextField[]> = {
    create: [
      {
        name: 'companyName',
        label: 'company.name',
        hint: 'company.name.hint',
        autocomplete: 'organization',
        max: 100,
      },
      { name: 'server', label: 'form.server', type: 'url', preset: location.origin },
      { name: 'serverCode', label: 'form.server-code', hint: 'form.server-code.hint' },
    ],
    join: this.link === '' ? [{ name: 'link', label: 'form.link', type: 'url' }] : [],
    device: [{ name: 'setupCode', label: 'form.setup-code', hint: 'form.setup-code.hint' }],
    recover: [
      { name: 'setupCode', label: 'form.setup-code', hint: 'form.setup-code.hint' },
      { name: 'recoveryKey', label: 'form.recovery-key' },
    ],
  };

  protected titleKey(path: Path) {
    return `welcome.${path}` as const;
  }
  protected hintKey(path: Path) {
    return `welcome.${path}.hint` as const;
  }
  protected textKey(path: Path) {
    return `welcome.${path}.text` as const;
  }
  protected passphraseStep(path: Path): number {
    return path === 'join' ? 1 : 2;
  }
  protected back(): void {
    if (this.step() > 1) this.go(this.step() - 1);
    else this.choose(null);
  }
  protected go(step: number): void {
    this.step.set(step);
    afterNextRender(
      () => {
        const { nativeElement: page } = this.#page;
        page.querySelector<HTMLInputElement>('fieldset:enabled input, form > div input')?.focus();
      },
      { injector: this.#injector },
    );
  }
  protected choose(path: Path | null): void {
    this.store.clearError();
    this.passphrase.set('');
    this.path.set(path);
    this.go(1);
  }

  protected async submit(event: Event, form: HTMLFormElement, path: Path): Promise<void> {
    event.preventDefault();
    // The fields of the other step are switched off, but still hold what was typed.
    const typed = (name: string) => {
      const field = form.elements.namedItem(name);
      return field instanceof HTMLInputElement ? field.value : '';
    };
    const text = (name: string) => typed(name).trim();
    if (path !== 'device' && this.step() < this.passphraseStep(path)) {
      this.store.clearError();
      this.go(this.passphraseStep(path));
      return;
    }
    const passphrase = this.passphrase();
    const common = { deviceName: deviceName(navigator.userAgent), passphrase };
    const vaultName = this.i18n.t('form.vault-name.default');
    if (path === 'device') {
      await this.store.run((c) =>
        c.addDevice({ ...common, passphrase: typed('passphrase'), setupCode: text('setupCode') }),
      );
    } else if (path === 'recover') {
      await this.store.run((c) =>
        c.recover({
          ...common,
          setupCode: text('setupCode'),
          recoveryKey: text('recoveryKey'),
        }),
      );
    } else {
      // The news that the vaults are open can come first. Without this, it would close this page,
      // and nobody would ever see the recovery kit.
      this.store.settingUp.set(true);
      try {
        const result = await this.store.run((c) =>
          path === 'join'
            ? c.join({ ...common, vaultName, link: this.link || text('link') })
            : c.createCompany({
                ...common,
                vaultName,
                companyName: text('companyName'),
                server: text('server'),
                serverCode: text('serverCode'),
                email: text('email'),
              }),
        );
        if (result !== null) this.kit.emit({ kit: result.value, steps: this.steps[path] });
      } finally {
        this.store.settingUp.set(false);
      }
    }
    const reason = this.store.reason();
    if (reason !== null) {
      if (this.step() > 1 && FIRST_STEP.has(reason)) this.go(1);
      return;
    }
    if (location.hash !== '') history.replaceState(null, '', location.pathname);
  }
}
