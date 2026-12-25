import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import type { RecoveryKit, Result } from '@besalock/client';
import { I18n, Icon } from '@besalock/ui';
import { Store } from '../store.ts';
import { Steps } from './steps.ts';

@Component({
  selector: 'bl-kit',
  imports: [Icon, Steps],
  // Closing the page by accident would lose the only copy.
  host: { '(window:beforeunload)': '$event.preventDefault()' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    @media print {
      .no-print {
        display: none;
      }
    }
  `,
  template: `
    @if (steps(); as count) {
      <bl-steps class="no-print" [step]="count" [of]="count" />
    }
    <h1 class="mb-2 text-2xl font-bold">{{ i18n.t('kit.title') }}</h1>
    <!-- Printed too, so that two sheets can be told apart. -->
    <p class="mb-2 text-sm text-muted">{{ i18n.t('kit.made', { date: i18n.date(made) }) }}</p>
    @if (steps() === null) {
      <p class="no-print notice mb-2">{{ i18n.t('kit.not-yet') }}</p>
    }
    <p class="mb-2">{{ i18n.t('kit.text') }}</p>
    <p class="notice notice-warning mb-5">{{ i18n.t('kit.warning') }}</p>
    <dl class="panel mb-5 divide-y divide-line">
      @for (row of rows(); track row.label) {
        <div class="px-4 py-2.5">
          <dt class="text-xs font-semibold text-muted">{{ row.label }}</dt>
          <dd class="font-mono break-all">{{ row.value }}</dd>
        </div>
      }
    </dl>
    <div class="no-print flex flex-col gap-4">
      <button type="button" class="btn btn-large w-full" (click)="print()">
        <bl-icon name="note" />{{ i18n.t('kit.print') }}
      </button>
      <form class="flex flex-col gap-4" (submit)="finish($event)">
        <div>
          <label class="field-label" for="bl-kit-check">{{ i18n.t('kit.confirm') }}</label>
          <input
            id="bl-kit-check"
            class="input input-large font-mono"
            autocomplete="off"
            required
            maxlength="4"
            spellcheck="false"
            [attr.aria-invalid]="wrong()"
            [value]="typed()"
            (input)="typed.set($any($event.target).value)"
          />
          @if (wrong()) {
            <p class="field-error" role="alert">{{ i18n.t('kit.mismatch') }}</p>
          }
        </div>
        @if (failed()) {
          <p class="notice notice-danger" role="alert">{{ failed() }}</p>
        }
        <button
          type="submit"
          class="btn btn-primary btn-large w-full"
          [disabled]="store.busy()"
          [attr.aria-busy]="store.busy()"
        >
          {{ i18n.t(store.busy() ? 'app.working' : 'kit.done') }}
        </button>
      </form>
      @if (steps() === null) {
        <button
          type="button"
          class="btn btn-ghost w-full"
          [disabled]="store.busy()"
          (click)="leave()"
        >
          {{ i18n.t(unsure() ? 'kit.leave.unsure' : 'kit.leave') }}
        </button>
      }
    </div>
  `,
})
export class Kit {
  protected readonly i18n = inject(I18n);
  readonly kit = input.required<RecoveryKit>();
  protected readonly store = inject(Store);
  /** How many steps the setup had. This is the last one. Null: a new kit for an account in use. */
  readonly steps = input.required<number | null>();
  readonly done = output();
  protected readonly typed = signal('');
  protected readonly wrong = signal(false);
  protected readonly failed = signal('');
  protected readonly unsure = signal(false);
  protected readonly made = Date.now();
  protected readonly rows = computed(() => {
    const kit = this.kit();
    return [
      { label: this.i18n.t('form.server'), value: kit.server },
      { label: this.i18n.t('form.email'), value: kit.email },
      { label: this.i18n.t('form.setup-code'), value: kit.setupCode },
      { label: this.i18n.t('form.recovery-key'), value: kit.recoveryKey },
    ];
  });
  protected print(): void {
    window.print();
  }
  protected async finish(event: Event): Promise<void> {
    event.preventDefault();
    const right = this.typed().trim().toUpperCase() === this.kit().recoveryKey.slice(-4);
    this.wrong.set(!right);
    if (!right) return;
    const ending = this.typed();
    if (this.steps() !== null) {
      // The kit of the setup counts already. If this is not noted now, a reminder says so later.
      await this.store.run((c) => c.confirmRecoveryKit(ending)).catch(() => null);
      this.store.clearError();
      this.done.emit();
      return;
    }
    await this.store.run(async (c) => {
      const result = await c.confirmRecoveryKit(ending);
      this.#show(result);
      return result;
    });
    this.store.clearError();
  }
  #show(result: Result): void {
    if (result.ok) {
      this.#end('done');
      return;
    }
    const { reason } = result;
    if (reason === 'conflict') this.#end('conflict');
    // Locked in between, or the server does not show the key it has just accepted.
    else if (reason === 'not_found' || reason === 'locked') this.#end('unsure');
    else {
      this.unsure.set(reason === 'kit_unsure');
      this.failed.set(
        this.i18n.t(reason === 'kit_unsure' ? 'error.kit_unsure' : 'kit.failed', {
          reason: this.i18n.t(`error.${reason}`),
        }),
      );
    }
  }
  protected async leave(): Promise<void> {
    await this.store.client.dropRecoveryKit();
    this.#end(this.unsure() ? 'unsure' : 'dropped');
  }
  #end(outcome: 'done' | 'dropped' | 'conflict' | 'unsure'): void {
    this.store.kitOutcome.set(outcome);
    this.done.emit();
  }
}
