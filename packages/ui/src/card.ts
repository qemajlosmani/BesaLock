import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';
import { Icon } from './icon.ts';

let nextId = 0;

/** One topic of a page: a small label, and below it a box with thin lines. */
@Component({
  selector: 'bl-card',
  imports: [Icon, NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'card', role: 'group', '[attr.aria-labelledby]': 'id' },
  template: `
    <ng-template #title>
      @if (foldable()) {
        <button
          type="button"
          class="card-fold"
          [attr.aria-expanded]="open()"
          (click)="open.set(!open())"
        >
          <span [id]="id">{{ heading() }}</span>
          <bl-icon name="down" [size]="16" class="marker" />
        </button>
      } @else {
        <span [id]="id" class="min-w-0 break-words">{{ heading() }}</span>
      }
    </ng-template>
    <div class="card-head">
      @if (level() === 2) {
        <h2 class="card-title" [class.as-written]="asWritten()">
          <ng-container [ngTemplateOutlet]="title" />
        </h2>
      } @else {
        <h3 class="card-title" [class.as-written]="asWritten()">
          <ng-container [ngTemplateOutlet]="title" />
        </h3>
      }
      <ng-content select="[action]" />
      <ng-content select="bl-help-link" />
    </div>
    <div class="card-box" [class.card-body]="!flush()" [hidden]="!open()"><ng-content /></div>
  `,
})
export class Card {
  readonly heading = input.required<string>();
  readonly level = input<2 | 3>(2);
  /** For rows that reach the edges. */
  readonly flush = input(false);
  /** For names that people have chosen. Other labels are in capital letters. */
  readonly asWritten = input(false);
  readonly foldable = input(false);
  readonly open = model(true);
  protected readonly id = `bl-card-${nextId++}`;
}
