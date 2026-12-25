import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { I18n } from './i18n.ts';
import { Icon } from './icon.ts';
import { Tile } from './tile.ts';

/** The title of a page with a line below it. What can be done there goes to the right. */
@Component({
  selector: 'bl-page-head',
  imports: [Icon, Tile],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'page-head', '[class.stays]': 'tile()' },
  template: `<div class="page-head-row">
    @if (back()) {
      <button
        type="button"
        class="btn-icon"
        [attr.aria-label]="i18n.t('app.back')"
        (click)="left.emit()"
      >
        <bl-icon name="back" [size]="20" />
      </button>
    }
    @if (tile()) {
      <bl-tile class="hidden! @md:inline-grid!" [name]="heading()" [large]="true" />
    }
    <div class="page-head-main">
      @if (level() === 1) {
        <h1 class="page-head-title">{{ heading() }}</h1>
      } @else {
        <h2 class="page-head-title">{{ heading() }}</h2>
      }
      @if (text()) {
        <p class="page-head-text">{{ text() }}</p>
      }
    </div>
    <div class="ml-auto flex flex-wrap items-center gap-2"><ng-content /></div>
  </div>`,
})
export class PageHead {
  protected readonly i18n = inject(I18n);
  readonly heading = input.required<string>();
  readonly text = input('');
  readonly level = input<1 | 2>(1);
  /** For an entry: with its first letter, and always in view. */
  readonly tile = input(false);
  readonly back = input(false);
  readonly left = output();
}
