import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
} from '@angular/core';
import { Clipboard } from './clipboard.ts';
import { I18n } from './i18n.ts';
import { Icon } from './icon.ts';
import { Tip } from './tip.ts';

/** One labelled value with copy, and show or hide for secrets. */
@Component({
  selector: 'bl-value-row',
  imports: [Icon, Tip],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `<div class="row-pad flex items-center gap-2 py-2.5">
    <dl class="min-w-0 flex-1">
      <dt class="text-xs text-muted">{{ label() }}</dt>
      <!-- Set as a whole: spaces around it in the template would be shown too. -->
      <dd
        class="break-words whitespace-pre-wrap"
        [class.font-mono]="secret() || mono()"
        [textContent]="shown()"
      ></dd>
    </dl>
    <ng-content />
    @if (secret()) {
      <button
        type="button"
        class="btn-icon"
        [blTip]="toggleLabel()"
        [attr.aria-label]="toggleLabel()"
        (click)="visible.set(!visible())"
      >
        <bl-icon [name]="visible() ? 'hidden' : 'eye'" />
      </button>
    }
    <button
      type="button"
      class="btn-icon"
      [blTip]="i18n.t('entry.copy', { name: label() })"
      [attr.aria-label]="i18n.t('entry.copy', { name: label() })"
      (click)="clipboard.copy(value())"
    >
      <bl-icon name="copy" />
    </button>
  </div>`,
})
export class ValueRow {
  protected readonly i18n = inject(I18n);
  protected readonly clipboard = inject(Clipboard);
  readonly label = input.required<string>();
  readonly value = input.required<string>();
  readonly secret = input(false);
  /** For addresses, where every letter counts. */
  readonly mono = input(false);
  /** Closed again for every new value: the next entry must not show its secret. */
  protected readonly visible = linkedSignal({ source: this.value, computation: () => false });
  protected readonly shown = computed(() =>
    this.secret() && !this.visible() ? '••••••••••••' : this.value(),
  );
  protected readonly toggleLabel = computed(() =>
    this.i18n.t(this.visible() ? 'entry.hide' : 'entry.show', { name: this.label() }),
  );
}
