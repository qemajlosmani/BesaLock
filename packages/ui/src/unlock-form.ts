import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { CapsLock } from './caps-lock.ts';
import { I18n } from './i18n.ts';
import { Icon } from './icon.ts';
import { Reveal } from './reveal.ts';

/** What is about to be opened, and the ways to open it. */
@Component({
  selector: 'bl-unlock-form',
  imports: [CapsLock, Icon, Reveal],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="mb-6 flex items-center gap-3 rounded-lg border border-line bg-page p-3">
      <span
        class="grid size-10 flex-none place-items-center rounded-lg bg-selected text-lg font-bold text-accent"
        aria-hidden="true"
        >{{ letter() }}</span
      >
      <span class="min-w-0">
        <span class="block truncate font-semibold">{{ place() }}</span>
        <span class="block truncate text-sm text-muted">{{ email() }}</span>
      </span>
    </div>
    @if (passkey()) {
      <button
        #first
        type="button"
        class="btn btn-primary btn-large w-full"
        [disabled]="busy()"
        [attr.aria-busy]="busy() && used() === 'passkey'"
        (click)="used.set('passkey'); withPasskey.emit()"
      >
        <bl-icon name="passkey" />{{ i18n.t('unlock.passkey') }}
      </button>
      <p class="my-5 flex items-center gap-3 text-sm text-muted">
        <span class="h-px flex-1 bg-line"></span>{{ i18n.t('unlock.or')
        }}<span class="h-px flex-1 bg-line"></span>
      </p>
    }
    <form (submit)="submit($event, passphrase)">
      <!-- Tells password managers which account the passphrase belongs to. -->
      <input
        type="email"
        class="input sr-only!"
        name="username"
        autocomplete="username"
        readonly
        tabindex="-1"
        aria-hidden="true"
        [value]="email()"
      />
      <label class="field-label" for="bl-passphrase">{{ i18n.t('form.passphrase') }}</label>
      <div class="field-box">
        <input
          #passphrase
          id="bl-passphrase"
          name="passphrase"
          type="password"
          class="input input-large"
          required
          autocomplete="current-password"
          aria-describedby="bl-unlock-message"
          [attr.aria-invalid]="error() !== ''"
        /><bl-reveal [field]="passphrase" [name]="i18n.t('form.passphrase')" />
      </div>
      <!-- Always there, so that a message moves nothing. -->
      <div id="bl-unlock-message" class="flow-root min-h-9">
        @if (error()) {
          <p class="field-error" role="alert">{{ error() }}</p>
        }
        <bl-caps-lock [field]="passphrase" />
      </div>
      <button
        type="submit"
        class="btn btn-large w-full"
        [class.btn-primary]="!passkey()"
        [disabled]="busy()"
        [attr.aria-busy]="busy() && used() === 'passphrase'"
      >
        {{ i18n.t(busy() && used() === 'passphrase' ? 'unlock.working' : 'unlock.action') }}
      </button>
    </form>
  `,
})
export class UnlockForm {
  protected readonly i18n = inject(I18n);
  readonly email = input('');
  readonly company = input('');
  readonly server = input('');
  readonly error = input('');
  readonly busy = input(false);
  /** Offers a passkey first. */
  readonly passkey = input(false);
  readonly unlock = output<string>();
  readonly withPasskey = output();

  protected readonly used = signal<'passphrase' | 'passkey'>('passphrase');
  protected readonly place = computed(
    () => this.company() || (URL.parse(this.server())?.host ?? this.server()),
  );
  protected readonly letter = computed(() => [...this.place()][0]?.toUpperCase() ?? '');

  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('passphrase');
  private readonly first = viewChild<ElementRef<HTMLButtonElement>>('first');

  constructor() {
    // The main action, so that a person can start at once.
    afterNextRender(() => {
      (this.first() ?? this.field()).nativeElement.focus();
    });
    effect(() => {
      if (this.error() !== '' && !this.busy() && this.used() === 'passphrase')
        this.field().nativeElement.focus();
    });
  }

  protected submit(event: Event, field: HTMLInputElement): void {
    event.preventDefault();
    this.used.set('passphrase');
    this.unlock.emit(field.value);
    field.value = '';
  }
}
