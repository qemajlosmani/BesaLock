import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { DEFAULT_PASSWORD_OPTIONS, generatePassword, type PasswordOptions } from '@besalock/core';
import { Clipboard } from './clipboard.ts';
import { I18n } from './i18n.ts';
import { Icon } from './icon.ts';
import { Tip } from './tip.ts';
import { StrengthMeter } from './strength-meter.ts';

const random = (length: number) => crypto.getRandomValues(new Uint8Array(length));
let nextId = 0;

/** Password generator. With `choosable` it offers the password to the form around it. */
@Component({
  selector: 'bl-generator',
  imports: [Icon, StrengthMeter, Tip],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="flex flex-col gap-4">
      <output
        class="block min-h-14 rounded-lg border border-line px-3 py-3 font-mono text-lg break-all"
        [attr.aria-label]="i18n.t('generator.result')"
        >{{ password() }}</output
      >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <bl-strength [password]="password()" />
        <span class="flex gap-1">
          <button
            type="button"
            class="btn-icon"
            [blTip]="i18n.t('generator.again')"
            [attr.aria-label]="i18n.t('generator.again')"
            (click)="again()"
          >
            <bl-icon name="refresh" />
          </button>
          <button
            type="button"
            class="btn-icon"
            [blTip]="i18n.t('entry.copy', { name: i18n.t('field.password') })"
            [attr.aria-label]="i18n.t('entry.copy', { name: i18n.t('field.password') })"
            (click)="clipboard.copy(password())"
          >
            <bl-icon name="copy" />
          </button>
        </span>
      </div>
      <fieldset class="flex flex-wrap gap-x-5 gap-y-2">
        <legend class="field-label">{{ i18n.t('generator.kind') }}</legend>
        @for (kind of kinds; track kind) {
          <label class="choice">
            <input
              type="radio"
              class="check radio"
              [name]="id + 'kind'"
              [checked]="options().kind === kind"
              (change)="changeKind(kind)"
            />{{ i18n.t(kind === 'characters' ? 'generator.characters' : 'generator.syllables') }}
          </label>
        }
      </fieldset>
      <div>
        <label class="field-label" [for]="id + 'length'">{{ lengthLabel() }}</label>
        <input
          type="range"
          class="range"
          [id]="id + 'length'"
          [min]="options().kind === 'characters' ? 8 : 4"
          [max]="options().kind === 'characters' ? 64 : 10"
          [value]="options().length"
          (input)="change({ length: +$any($event.target).value })"
        />
      </div>
      <div class="flex flex-wrap gap-x-5 gap-y-2">
        <label class="choice">
          <input
            type="checkbox"
            class="check"
            [checked]="options().digits"
            (change)="change({ digits: $any($event.target).checked })"
          />{{ i18n.t('generator.digits') }}
        </label>
        @if (options().kind === 'characters') {
          <label class="choice">
            <input
              type="checkbox"
              class="check"
              [checked]="options().symbols"
              (change)="change({ symbols: $any($event.target).checked })"
            />{{ i18n.t('generator.symbols') }}
          </label>
        }
      </div>
      @if (choosable()) {
        <button type="button" class="btn self-start" (click)="chosen.emit(password())">
          <bl-icon name="check" />{{ i18n.t('generator.use') }}
        </button>
      }
    </div>
  `,
})
export class Generator {
  protected readonly i18n = inject(I18n);
  protected readonly clipboard = inject(Clipboard);
  readonly choosable = input(false);
  readonly chosen = output<string>();
  protected readonly id = `bl-generator-${nextId++}-`;
  protected readonly kinds = ['characters', 'syllables'] as const;
  protected readonly options = signal(DEFAULT_PASSWORD_OPTIONS);
  protected readonly password = signal(generatePassword(DEFAULT_PASSWORD_OPTIONS, random));
  protected readonly lengthLabel = computed(() =>
    this.i18n.t(this.options().kind === 'characters' ? 'generator.length' : 'generator.groups', {
      n: this.options().length,
    }),
  );

  protected change(change: Partial<PasswordOptions>): void {
    this.options.update((options) => ({ ...options, ...change }));
    this.again();
  }
  protected changeKind(kind: PasswordOptions['kind']): void {
    this.change({ kind, length: kind === 'characters' ? 20 : 5 });
  }
  protected again(): void {
    this.password.set(generatePassword(this.options(), random));
  }
}
