import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  Injectable,
  signal,
  viewChild,
  effect,
} from '@angular/core';
import { I18n } from './i18n.ts';
import { Icon } from './icon.ts';

interface Question {
  text: string;
  action: string;
  answer: (yes: boolean) => void;
}

/** Asks before something is lost. `ask` resolves to true only after the person agreed. */
@Injectable({ providedIn: 'root' })
export class Confirm {
  readonly question = signal<Question | null>(null);
  ask(text: string, action: string): Promise<boolean> {
    this.question()?.answer(false);
    return new Promise((resolve) => {
      this.question.set({
        text,
        action,
        answer: (yes) => {
          this.question.set(null);
          resolve(yes);
        },
      });
    });
  }
}

/** Place once per page. The browser's own dialog keeps the focus inside. */
@Component({
  selector: 'bl-confirm',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<dialog
    #dialog
    class="dialog text-center"
    aria-labelledby="bl-confirm-title"
    aria-describedby="bl-confirm-text"
    (cancel)="$event.preventDefault(); confirm.question()?.answer(false)"
  >
    <span class="dialog-icon dialog-icon-danger"><bl-icon name="warning" [size]="24" /></span>
    <h2 id="bl-confirm-title" class="mb-4 text-lg font-semibold">
      {{ confirm.question()?.action }}
    </h2>
    <p id="bl-confirm-text" class="mb-6 text-muted">{{ confirm.question()?.text }}</p>
    <div class="flex gap-2">
      <button type="button" class="btn flex-1" (click)="confirm.question()?.answer(false)">
        {{ i18n.t('app.cancel') }}
      </button>
      <button
        type="button"
        class="btn btn-danger-solid flex-1"
        (click)="confirm.question()?.answer(true)"
      >
        {{ confirm.question()?.action }}
      </button>
    </div>
  </dialog>`,
})
export class ConfirmDialog {
  protected readonly i18n = inject(I18n);
  protected readonly confirm = inject(Confirm);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  constructor() {
    effect(() => {
      const dialog = this.dialog().nativeElement;
      if (this.confirm.question() === null) dialog.close();
      else if (!dialog.open) dialog.showModal();
    });
  }
}
