import {
  ChangeDetectionStrategy,
  Component,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgSelectComponent, NgLabelTemplateDirective } from '@ng-select/ng-select';
import { I18n } from './i18n.ts';

export interface Choice {
  value: string;
  label: string;
}
/** From this many choices on, typing searches the list. */
const SEARCH_FROM = 9;
let nextId = 0;

/** The one dropdown of BesaLock. A lint rule refuses <select>, so that all of them look alike. */
@Component({
  selector: 'bl-dropdown',
  imports: [FormsModule, NgLabelTemplateDirective, NgSelectComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block min-w-0', '[id]': 'id' },
  // The list is drawn inside this element. Outside, an open dialog would block it.
  template: `<ng-select
    bindLabel="label"
    bindValue="value"
    [items]="$any(choices())"
    [labelForId]="fieldId() || id + '-field'"
    [ariaLabel]="$any(label() || null)"
    [ariaLabelDropdown]="label() || i18n.t('dropdown.list')"
    [clearable]="false"
    [searchable]="choices().length >= searchFrom"
    [disabled]="disabled()"
    [notFoundText]="i18n.t('dropdown.none')"
    [appendTo]="'#' + id"
    [inputAttrs]="{ 'aria-describedby': id + '-value', 'aria-haspopup': 'listbox' }"
    [keyDownFn]="keepEscape"
    [ngModel]="value()"
    (ngModelChange)="changed.emit($event)"
  >
    <ng-template ng-label-tmp let-item="item">
      <span class="ng-value-label" [id]="id + '-value'">{{ item.label }}</span>
    </ng-template>
  </ng-select>`,
})
export class Dropdown {
  protected readonly i18n = inject(I18n);
  private readonly select = viewChild.required(NgSelectComponent);
  readonly choices = input.required<readonly Choice[]>();
  readonly value = input.required<string>();
  /** ID of the field, for a <label for="…">. */
  readonly fieldId = input('');
  /** Name for screen readers where no label is visible. */
  readonly label = input('');
  readonly disabled = input(false);
  readonly changed = output<string>();
  protected readonly id = `bl-dropdown-${nextId++}`;
  protected readonly searchFrom = SEARCH_FROM;

  /** Shows the given value again, after a change was refused. */
  reset(): void {
    this.select().writeValue(this.value());
  }
  /** Escape closes the open list only, not the dialog or form around it. */
  protected readonly keepEscape = (event: KeyboardEvent): boolean => {
    if (event.key === 'Escape' && this.select().isOpen()) {
      event.stopPropagation();
      event.preventDefault();
    }
    return true;
  };
}
